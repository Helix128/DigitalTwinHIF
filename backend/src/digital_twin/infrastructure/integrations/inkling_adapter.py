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


def _extract_json_object(raw_text: str) -> dict[str, Any]:
    """Extrae un objeto JSON válido, limpiando fences markdown si el modelo los incluye."""
    text = raw_text.strip()
    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    fenced = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.IGNORECASE | re.DOTALL).strip()
    try:
        parsed = json.loads(fenced)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    start = fenced.find("{")
    end = fenced.rfind("}")
    if start != -1 and end > start:
        try:
            parsed = json.loads(fenced[start : end + 1])
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            pass

    raise ExternalIntegrationError("La respuesta de Inkling no contiene un JSON válido.")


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
    ) -> None:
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

        system_prompt = (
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
        except httpx.HTTPError as exc:
            raise ExternalIntegrationError(f"Error de red al consultar Inkling: {exc}") from exc

        if resp.status_code >= 400:
            raise ExternalIntegrationError(
                f"Inkling devolvió HTTP {resp.status_code}: {resp.text[:300]}"
            )

        try:
            body = resp.json()
            raw_text = body["choices"][0]["message"]["content"]
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise ExternalIntegrationError(
                "Formato inesperado en la respuesta de Inkling chat/completions."
            ) from exc

        parsed = _extract_json_object(str(raw_text))

        return ProposalPatch(
            id=str(parsed.get("id", "inkling_draft")),
            name=str(parsed.get("name", "Propuesta asistida por Inkling")),
            summary=str(parsed.get("summary", "")),
            signal_overrides=tuple(
                SignalPhaseOverride(
                    intersection_id=str(ov["intersection_id"]),
                    phase_id=str(ov["phase_id"]),
                    green_s=int(ov["green_s"]),
                )
                for ov in parsed.get("signal_overrides", ())
            ),
            lane_overrides=tuple(
                LaneOverride(
                    link_id=str(ov["link_id"]),
                    lanes=int(ov["lanes"]),
                    saturation_flow_vph=(
                        float(ov["saturation_flow_vph"])
                        if ov.get("saturation_flow_vph") is not None
                        else None
                    ),
                )
                for ov in parsed.get("lane_overrides", ())
            ),
            offset_overrides={
                str(k): int(v) for k, v in parsed.get("offset_overrides", {}).items()
            },
            assumptions=tuple(str(a) for a in parsed.get("assumptions", ())),
            data_gaps=tuple(str(g) for g in parsed.get("data_gaps", ())),
            source_pages=tuple(source_pages),
            confirmed_by_human=False,
        )
