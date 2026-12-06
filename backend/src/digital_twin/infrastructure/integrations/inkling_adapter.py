"""Adaptador Inkling (OpenAI-compatible) para modelamiento de propuestas nuevas."""

from __future__ import annotations

import base64
import json
import re
from typing import Any

import httpx
from mistralai.client import Mistral

from digital_twin.domain.errors import ExternalIntegrationError
from digital_twin.domain.models import (
    CaseStudy,
    LaneOverride,
    ProposalPatch,
    SignalPhaseOverride,
)


def _strip_think_blocks(raw_text: str) -> str:
    """Elimina bloques `<think>...</think>` emitidos por modelos de razonamiento."""
    cleaned = re.sub(r"<think>.*?</think>", "", raw_text, flags=re.IGNORECASE | re.DOTALL)
    return cleaned.strip()


def _iter_json_dicts(text: str) -> list[dict[str, Any]]:
    """Escanea objetos JSON balanceados usando `JSONDecoder.raw_decode`."""
    decoder = json.JSONDecoder()
    found: list[dict[str, Any]] = []
    idx = 0
    length = len(text)
    while idx < length:
        brace = text.find("{", idx)
        if brace == -1:
            break
        try:
            obj, end_idx = decoder.raw_decode(text, brace)
        except json.JSONDecodeError:
            idx = brace + 1
            continue
        if isinstance(obj, dict):
            found.append(obj)
            idx = end_idx
        else:
            idx = brace + 1
    return found


def _extract_json_object(raw_text: str) -> dict[str, Any]:
    """Extrae un objeto JSON válido, limpiando `<think>` y fences markdown si existen."""
    text = _strip_think_blocks(raw_text)
    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    fence_matches = list(
        re.finditer(r"```(?:json)?\s*(.*?)\s*```", text, flags=re.IGNORECASE | re.DOTALL)
    )
    for match in reversed(fence_matches):
        candidate = match.group(1).strip()
        try:
            parsed = json.loads(candidate)
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            for obj in reversed(_iter_json_dicts(candidate)):
                return obj

    fenced = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.IGNORECASE | re.DOTALL).strip()
    try:
        parsed = json.loads(fenced)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    candidates = _iter_json_dicts(fenced)
    if candidates:
        patch_keys = {"id", "name", "signal_overrides", "lane_overrides", "offset_overrides"}
        for obj in reversed(candidates):
            if patch_keys.intersection(obj.keys()):
                return obj
        return candidates[-1]

    raise ExternalIntegrationError("La respuesta de Inkling no contiene un JSON válido.")


def _extract_message_text(body: dict[str, Any]) -> str:
    """Extrae el texto principal de la respuesta OpenAI-compatible de Inkling."""
    try:
        message = body["choices"][0]["message"]
    except (KeyError, IndexError, TypeError) as exc:
        raise ExternalIntegrationError(
            "Formato inesperado en la respuesta de Inkling chat/completions."
        ) from exc

    if not isinstance(message, dict):
        raise ExternalIntegrationError(
            "Formato inesperado en el mensaje de Inkling chat/completions."
        )

    content = message.get("content")
    if isinstance(content, str) and content.strip():
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, dict) and isinstance(item.get("text"), str):
                parts.append(item["text"])
            elif isinstance(item, str):
                parts.append(item)
        joined = "\n".join(parts).strip()
        if joined:
            return joined

    for fallback_key in ("reasoning", "reasoning_content"):
        fallback = message.get(fallback_key)
        if isinstance(fallback, str) and fallback.strip():
            return fallback

    raise ExternalIntegrationError("La respuesta de Inkling llegó sin contenido utilizable.")


class InklingProposalDrafterAdapter:
    """Compila instrucciones humanas (y extractos OCR de PDFs vía Mistral) en un ProposalPatch.

    El modelo NUNCA calcula métricas viales ni VPN; su salida pasa siempre por
    `Network.validate_proposal_patch()` antes de llegar al simulador determinista.
    """

    def __init__(
        self,
        *,
        api_key: str,
        base_url: str = "https://inkling.velum.sh/v1",
        model: str = "inkling-2-mini",
        mistral_api_key: str = "",
        mistral_ocr_model: str = "mistral-ocr-latest",
        timeout_seconds: float = 30.0,
        transport: httpx.AsyncBaseTransport | None = None,
        system_prompt: str | None = None,
    ) -> None:
        self._system_prompt = system_prompt
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._model = model
        self._mistral_api_key = mistral_api_key
        self._mistral_ocr_model = mistral_ocr_model
        self._timeout = timeout_seconds
        self._transport = transport

    async def draft_from_prompt(
        self,
        *,
        case: CaseStudy,
        user_prompt: str,
        pdf_bytes: bytes | None = None,
        pdf_filename: str | None = None,
    ) -> ProposalPatch:
        if not self._api_key:
            raise ExternalIntegrationError("INKLING_API_KEY no configurada en `.env`.")

        ocr_excerpt = ""
        source_pages: list[str] = []

        if pdf_bytes:
            if not self._mistral_api_key:
                raise ExternalIntegrationError(
                    "MISTRAL_API_KEY no configurada en `.env` para ejecutar OCR sobre PDFs adjuntos."
                )
            mistral_client = Mistral(api_key=self._mistral_api_key)
            b64_pdf = base64.b64encode(pdf_bytes).decode("ascii")
            ocr_resp = await mistral_client.ocr.process_async(
                model=self._mistral_ocr_model,
                document={
                    "type": "document_url",
                    "document_url": f"data:application/pdf;base64,{b64_pdf}",
                },
            )
            chunks = []
            for idx, page in enumerate(ocr_resp.pages[:8], start=1):
                source_pages.append(f"{pdf_filename or 'documento.pdf'}#p.{idx}")
                chunks.append(f"[Página {idx}]\n{page.markdown[:2000]}")
            ocr_excerpt = "\n\n".join(chunks)

        network_catalog = {
            "links": [
                {"id": lk.id, "name": lk.name, "lanes": lk.lanes, "is_transversal": lk.is_transversal}
                for lk in case.network.links
            ],
            "signal_plans": [
                {
                    "intersection_id": sp.intersection_id,
                    "offset_s": sp.offset_s,
                    "phases": [
                        {"id": ph.id, "name": ph.name, "green_s": ph.green_s}
                        for ph in sp.phases
                    ],
                }
                for sp in case.base_plans
            ],
        }

        system_prompt = self._system_prompt or (
            "Eres un asistente de ingeniería de tránsito. Tu única tarea es traducir una "
            "solicitud o extracto de expediente en un JSON ProposalPatch usando EXCLUSIVAMENTE "
            "los IDs reales de tramos, cruces y fases provistos en el catálogo de red. "
            "No inventes IDs, no calcules demoras ni VPN, y declara explícitamente supuestos y brechas. "
            "Responde SOLO con JSON válido con las claves: "
            "id, name, summary, signal_overrides ([{intersection_id, phase_id, green_s}]), "
            "lane_overrides ([{link_id, lanes, saturation_flow_vph}]), "
            "offset_overrides ({intersection_id: offset_s}), assumptions ([str]), data_gaps ([str])."
        )

        user_content = (
            f"Catálogo real de la red ({case.id}):\n{json.dumps(network_catalog, ensure_ascii=False)}\n\n"
            f"Solicitud del usuario:\n{user_prompt}\n"
        )
        if ocr_excerpt:
            user_content += f"\nExtracto OCR del documento:\n{ocr_excerpt}\n"

        headers = {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": self._model,
            "temperature": 0.1,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_content},
            ],
        }

        try:
            async with httpx.AsyncClient(
                timeout=self._timeout,
                transport=self._transport,
            ) as client:
                resp = await client.post(
                    f"{self._base_url}/chat/completions",
                    headers=headers,
                    json=payload,
                )
                if resp.status_code in (400, 422) and "response_format" in payload:
                    fallback_payload = {
                        k: v for k, v in payload.items() if k != "response_format"
                    }
                    resp = await client.post(
                        f"{self._base_url}/chat/completions",
                        headers=headers,
                        json=fallback_payload,
                    )
        except httpx.HTTPError as exc:
            raise ExternalIntegrationError(f"Error de red al consultar Inkling: {exc}") from exc

        if resp.status_code >= 400:
            raise ExternalIntegrationError(
                f"Inkling devolvió HTTP {resp.status_code}: {resp.text[:300]}"
            )

        try:
            body = resp.json()
        except ValueError as exc:
            raise ExternalIntegrationError(
                "Formato inesperado en la respuesta de Inkling chat/completions."
            ) from exc

        raw_text = _extract_message_text(body)
        parsed = _extract_json_object(raw_text)

        raw_signal_overrides = parsed.get("signal_overrides") or ()
        raw_lane_overrides = parsed.get("lane_overrides") or ()
        raw_offset_overrides = parsed.get("offset_overrides") or {}
        raw_assumptions = parsed.get("assumptions") or ()
        raw_data_gaps = parsed.get("data_gaps") or ()

        if not isinstance(raw_signal_overrides, (list, tuple)):
            raise ExternalIntegrationError("El campo 'signal_overrides' debe ser una lista.")
        if not isinstance(raw_lane_overrides, (list, tuple)):
            raise ExternalIntegrationError("El campo 'lane_overrides' debe ser una lista.")
        if not isinstance(raw_offset_overrides, dict):
            raise ExternalIntegrationError("El campo 'offset_overrides' debe ser un objeto.")

        try:
            signal_overrides = tuple(
                SignalPhaseOverride(
                    intersection_id=str(ov["intersection_id"]),
                    phase_id=str(ov["phase_id"]),
                    green_s=int(ov["green_s"]),
                )
                for ov in raw_signal_overrides
            )
            lane_overrides = tuple(
                LaneOverride(
                    link_id=str(ov["link_id"]),
                    lanes=int(ov["lanes"]),
                    saturation_flow_vph=(
                        float(ov["saturation_flow_vph"])
                        if ov.get("saturation_flow_vph") is not None
                        else None
                    ),
                )
                for ov in raw_lane_overrides
            )
            offset_overrides = {str(k): int(v) for k, v in raw_offset_overrides.items()}
        except (KeyError, TypeError, ValueError) as exc:
            raise ExternalIntegrationError(
                f"Estructura inválida en los overrides devueltos por Inkling: {exc}"
            ) from exc

        return ProposalPatch(
            id=str(parsed.get("id") or "inkling_draft"),
            name=str(parsed.get("name") or "Propuesta asistida por Inkling"),
            summary=str(parsed.get("summary") or ""),
            signal_overrides=signal_overrides,
            lane_overrides=lane_overrides,
            offset_overrides=offset_overrides,
            assumptions=tuple(str(a) for a in raw_assumptions),
            data_gaps=tuple(str(g) for g in raw_data_gaps),
            source_pages=tuple(source_pages),
            confirmed_by_human=False,
        )
