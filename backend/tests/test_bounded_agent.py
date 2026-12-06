"""El ejecutor acotado termina siempre: pasos, tiempo, repetición, falta de progreso y una sola autorrevisión."""

from __future__ import annotations

import asyncio
import json
from typing import Any

from digital_twin.application.bounded_agent import (
    AgentLimits, AssistantTurn, BoundedAgent, ToolCall, ToolResult, call_key,
)
from digital_twin.application.data_agent import Budget
from digital_twin.domain.errors import ExternalIntegrationError


class Script:
    """Modelo falso: devuelve turnos de una lista y repite el último; cuenta llamadas y si recibió herramientas."""

    model_name = "fake"

    def __init__(self, turns: list[AssistantTurn], boom: Exception | None = None, delay_s: float = 0.0) -> None:
        self.turns, self.calls, self.with_tools, self.boom, self.delay = turns, 0, [], boom, delay_s

    async def chat(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]] | None) -> AssistantTurn:
        self.calls += 1
        self.with_tools.append(tools is not None)
        if self.delay:
            await asyncio.sleep(self.delay)
        if self.boom:
            raise self.boom
        return self.turns[min(self.calls - 1, len(self.turns) - 1)]


def _call(i: int, name: str = "t", **args: Any) -> ToolCall:
    return ToolCall(id=f"c{i}", name=name, arguments=args or {"n": i})


def _run(model: Script, *, budget: Budget | None = None, limits: AgentLimits | None = None, progress: bool = True,
         review=None, parse=None):  # type: ignore[no-untyped-def]
    executed: list[ToolCall] = []

    async def run_tool(c: ToolCall) -> ToolResult:
        executed.append(c)
        return ToolResult("{}", progress=progress)

    agent = BoundedAgent(model, limits)
    out = asyncio.run(agent.run(
        messages=[{"role": "user", "content": "x"}], schemas=[{"type": "function"}], budget=budget or Budget(max_steps=12),
        run_tool=run_tool, parse_final=parse or (lambda t: json.loads(t) if t.startswith("{") else None), review=review,
    ))
    return out, executed


def test_modelo_que_nunca_para_de_pedir_herramientas_termina_por_pasos() -> None:
    m = Script([AssistantTurn("", (_call(0),))])  # mismo pedido para siempre
    out, executed = _run(m, budget=Budget(max_steps=6), limits=AgentLimits(max_no_progress_turns=99))
    assert out.final is None and m.calls <= 6 and out.stop_reason in ("steps", "sin_formato")
    assert len(executed) == 1 and out.repeats_rejected >= 1  # la repetición no se ejecuta


def test_cada_llamada_distinta_con_progreso_igual_termina_por_pasos() -> None:
    n = {"i": 0}

    class Endless(Script):
        async def chat(self, messages, tools):  # type: ignore[no-untyped-def]
            self.calls += 1
            n["i"] += 1
            return AssistantTurn("", (_call(n["i"]),))

    m = Endless([])
    out, executed = _run(m, budget=Budget(max_steps=5), limits=AgentLimits(max_no_progress_turns=99, max_total_tool_calls=99))
    assert m.calls == 5 and out.stop_reason in ("steps", "sin_formato") and out.final is None
    assert len(executed) <= 4


def test_sin_progreso_se_fuerza_el_cierre_y_se_acepta_el_final() -> None:
    n = {"i": 0}

    class Hesitant(Script):
        async def chat(self, messages, tools):  # type: ignore[no-untyped-def]
            self.calls += 1
            self.with_tools.append(tools is not None)
            n["i"] += 1
            return AssistantTurn("", (_call(n["i"]),)) if tools is not None else AssistantTurn('{"ok": true}')

    m = Hesitant([])
    out, _ = _run(m, budget=Budget(max_steps=20), progress=False, limits=AgentLimits(max_no_progress_turns=2))
    assert out.final == {"ok": True} and out.forced_final and out.stop_reason == "final"
    assert m.with_tools[-1] is False and m.calls == 3  # 2 turnos sin progreso y cierre sin herramientas


def test_tope_de_herramientas_por_turno_y_por_corrida() -> None:
    m = Script([AssistantTurn("", tuple(_call(i) for i in range(10))), AssistantTurn('{"ok": 1}')])
    out, executed = _run(m, limits=AgentLimits(max_tool_calls_per_turn=3))
    assert len(executed) == 3 and out.final == {"ok": 1}


def test_una_sola_autorrevision_y_luego_se_acepta() -> None:
    m = Script([AssistantTurn('{"v": 1}'), AssistantTurn('{"v": 2}'), AssistantTurn('{"v": 3}')])
    pasadas: list[Any] = []

    def review(x: Any) -> list[str]:
        pasadas.append(x)
        return ["id inventado"]  # siempre objeta

    out, _ = _run(m, review=review)
    assert out.reviews == 1 and out.final == {"v": 2} and len(pasadas) == 1 and m.calls == 2


def test_sin_errores_no_hay_revision() -> None:
    m = Script([AssistantTurn('{"v": 1}')])
    out, _ = _run(m, review=lambda x: [])
    assert out.reviews == 0 and out.final == {"v": 1} and m.calls == 1


def test_respuesta_sin_formato_se_pide_una_vez_y_luego_se_rinde() -> None:
    m = Script([AssistantTurn("no es json")])
    out, _ = _run(m)
    assert out.final is None and out.stop_reason == "sin_formato" and m.calls == 2


def test_modelo_caido_y_tiempo_agotado_no_cuelgan() -> None:
    out, _ = _run(Script([], boom=ExternalIntegrationError("caído")))
    assert out.stop_reason == "modelo" and "caído" in out.warnings[0]
    slow = Script([AssistantTurn('{"a":1}')], delay_s=0.5)
    out2, _ = _run(slow, budget=Budget(max_steps=5, timeout_s=0.05), limits=AgentLimits(finalize_margin_s=0.0))
    assert out2.stop_reason == "tiempo" and out2.final is None


def test_clave_de_llamada_ignora_el_orden_de_los_argumentos() -> None:
    assert call_key(ToolCall("1", "a", {"x": 1, "y": 2})) == call_key(ToolCall("2", "a", {"y": 2, "x": 1}))
    assert call_key(ToolCall("1", "a", {"x": 1})) != call_key(ToolCall("1", "b", {"x": 1}))
