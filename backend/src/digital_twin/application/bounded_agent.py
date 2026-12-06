"""Ejecutor acotado de agentes con herramientas (docs/decisiones/variables-por-tipo.md, paso 5).

Garantiza que el bucle termina aunque el modelo no pare de pedir herramientas:
- tope de pasos y de tiempo total (presupuesto compartido con las herramientas);
- tope de herramientas por turno y por corrida;
- rechazo de llamadas repetidas (misma herramienta con los mismos argumentos);
- corte por falta de progreso: tras N turnos de herramientas sin información nueva se fuerza el cierre;
- como máximo una pasada de autorrevisión, con la lista de errores de validación y sin herramientas nuevas.

Es genérico: no sabe de Croma ni de variables. Quien lo usa aporta las herramientas, el parseo del resultado final y,
si quiere, la revisión. Solo usa `domain/` y la biblioteca estándar.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass, field
from typing import Any, Protocol

from digital_twin.domain.errors import DomainError

NUDGE_FINAL = "Entrega ahora SOLO el JSON final con el esquema pedido."


@dataclass(frozen=True)
class ToolCall:
    id: str
    name: str
    arguments: dict[str, Any]


@dataclass(frozen=True)
class AssistantTurn:
    content: str = ""
    tool_calls: tuple[ToolCall, ...] = ()


class ChatModelPort(Protocol):
    model_name: str

    async def chat(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]] | None) -> AssistantTurn: ...


class StepBudget(Protocol):
    @property
    def steps_left(self) -> int: ...

    def remaining_s(self) -> float: ...

    def take_step(self) -> None: ...


@dataclass(frozen=True)
class ToolResult:
    body: str
    # ¿trajo información nueva (URLs, documentos, datos)? Sin progreso repetido el bucle se cierra.
    progress: bool = True


@dataclass(frozen=True)
class AgentLimits:
    max_tool_calls_per_turn: int = 4
    max_total_tool_calls: int = 24
    finalize_margin_s: float = 15.0
    max_no_progress_turns: int = 3
    max_reviews: int = 1


@dataclass
class AgentOutcome:
    final: Any | None = None
    warnings: list[str] = field(default_factory=list)
    stop_reason: str = ""  # final | steps | tiempo | modelo | sin_formato | sin_progreso | herramientas
    tool_calls: int = 0
    repeats_rejected: int = 0
    reviews: int = 0
    forced_final: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {"stop_reason": self.stop_reason, "tool_calls": self.tool_calls, "repeats_rejected": self.repeats_rejected,
                "reviews": self.reviews, "forced_final": self.forced_final}


def call_key(call: ToolCall) -> str:
    raw = json.dumps(call.arguments, sort_keys=True, ensure_ascii=False, default=str)
    return f"{call.name}:{hashlib.sha256(raw.encode()).hexdigest()[:16]}"


def _assistant_with_calls(turn: AssistantTurn) -> dict[str, Any]:
    return {
        "role": "assistant", "content": turn.content or None,
        "tool_calls": [{"id": c.id, "type": "function",
                        "function": {"name": c.name, "arguments": json.dumps(c.arguments, ensure_ascii=False)}}
                       for c in turn.tool_calls],
    }


def _error_body(msg: str) -> str:
    return json.dumps({"error": msg}, ensure_ascii=False)


class BoundedAgent:
    def __init__(self, model: ChatModelPort, limits: AgentLimits | None = None) -> None:
        self._model = model
        self._limits = limits or AgentLimits()

    async def run(
        self,
        *,
        messages: list[dict[str, Any]],
        schemas: list[dict[str, Any]],
        budget: StepBudget,
        run_tool: Callable[[ToolCall], Awaitable[ToolResult]],
        parse_final: Callable[[str], Any | None],
        review: Callable[[Any], Sequence[str]] | None = None,
        timeout_label: str = "Tiempo total agotado esperando al modelo.",
        nudge: str = NUDGE_FINAL,
    ) -> AgentOutcome:
        lim = self._limits
        out = AgentOutcome()
        seen: set[str] = set()
        nudged, no_progress = False, 0
        while budget.steps_left > 0 and budget.remaining_s() > 0:
            force_final = (
                budget.steps_left <= 1 or budget.remaining_s() < lim.finalize_margin_s
                or no_progress >= lim.max_no_progress_turns or out.tool_calls >= lim.max_total_tool_calls
            )
            if force_final and (no_progress >= lim.max_no_progress_turns or out.tool_calls >= lim.max_total_tool_calls):
                out.forced_final = True
            budget.take_step()
            try:
                turn = await asyncio.wait_for(
                    self._model.chat(messages, None if force_final else schemas), max(budget.remaining_s(), 0.1)
                )
            except asyncio.TimeoutError:
                out.warnings.append(timeout_label)
                out.stop_reason = "tiempo"
                return out
            except DomainError as exc:
                out.warnings.append(f"Modelo no disponible: {exc}")
                out.stop_reason = "modelo"
                return out
            if not turn.tool_calls or force_final:
                parsed = parse_final(turn.content)
                if parsed is not None:
                    errors = list(review(parsed)) if review and out.reviews < lim.max_reviews else []
                    if errors and budget.steps_left > 0 and budget.remaining_s() > lim.finalize_margin_s:
                        out.reviews += 1  # una sola autorrevisión: el modelo corrige sin herramientas nuevas
                        messages.append({"role": "assistant", "content": turn.content or ""})
                        messages.append({"role": "user", "content": "Revisa tu respuesta y corrígela. Problemas: "
                                         + "; ".join(errors)[:800] + ". Entrega de nuevo SOLO el JSON final."})
                        nudged = True
                        no_progress = lim.max_no_progress_turns  # ya no se piden herramientas
                        continue
                    out.final = parsed
                    out.stop_reason = "final"
                    return out
                if not nudged and budget.steps_left > 0:
                    nudged = True
                    messages.append({"role": "assistant", "content": turn.content or ""})
                    messages.append({"role": "user", "content": nudge})
                    continue
                out.warnings.append("La IA no entregó un informe estructurado válido.")
                out.stop_reason = "sin_formato"
                return out
            messages.append(_assistant_with_calls(turn))
            progressed = False
            for i, call in enumerate(turn.tool_calls):
                if i >= lim.max_tool_calls_per_turn:
                    body = _error_body(f"Máximo {lim.max_tool_calls_per_turn} herramientas por turno.")
                elif out.tool_calls >= lim.max_total_tool_calls:
                    body = _error_body(f"Máximo {lim.max_total_tool_calls} llamadas a herramientas por corrida.")
                elif (key := call_key(call)) in seen:
                    out.repeats_rejected += 1
                    body = _error_body("Llamada repetida: ya tienes ese resultado. Usa otra consulta o entrega el informe.")
                else:
                    seen.add(key)
                    out.tool_calls += 1
                    res = await run_tool(call)
                    body, progressed = res.body, progressed or res.progress
                messages.append({"role": "tool", "tool_call_id": call.id, "content": body})
            no_progress = 0 if progressed else no_progress + 1
        out.warnings.append("Presupuesto de pasos o tiempo agotado antes del informe final.")
        out.stop_reason = "steps" if budget.steps_left <= 0 else "tiempo"
        return out
