"""Adaptador Mistral AI para acelerar el modelamiento de propuestas nuevas (texto + PDF OCR)."""

from __future__ import annotations

import base64
import json
from typing import Any

from mistralai.client import Mistral

from digital_twin.domain.errors import ExternalIntegrationError
from digital_twin.domain.models import (
    CaseStudy,
    LaneOverride,
    ProposalPatch,
    SignalPhaseOverride,
)


class MistralProposalDrafterAdapter:
    """Compila instrucciones humanas o PDFs en un ProposalPatch estructurado.

    El modelo NUNCA calcula métricas viales ni VPN; su salida pasa siempre por
    `Network.validate_proposal_patch()` antes de llegar al simulador determinista.
    """

    def __init__(
        self,
        *,
        api_key: str,
        model: str = "mistral-small-latest",
        ocr_model: str = "mistral-ocr-latest",
        system_prompt: str | None = None,
    ) -> None:
        self._system_prompt = system_prompt
        self._api_key = api_key
        self._model = model
        self._ocr_model = ocr_model

    async def draft_from_prompt(
        self,
        *,
        case: CaseStudy,
        user_prompt: str,
        pdf_bytes: bytes | None = None,
        pdf_filename: str | None = None,
    ) -> ProposalPatch:
        if not self._api_key:
            raise ExternalIntegrationError("MISTRAL_API_KEY no configurada en `.env`.")

        client = Mistral(api_key=self._api_key)
        ocr_excerpt = ""
        source_pages: list[str] = []

        if pdf_bytes:
            b64_pdf = base64.b64encode(pdf_bytes).decode("ascii")
            ocr_resp = await client.ocr.process_async(
                model=self._ocr_model,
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

        chat_resp = await client.chat.complete_async(
            model=self._model,
            response_format={"type": "json_object"},
            temperature=0.1,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_content},
            ],
        )

        raw_text = chat_resp.choices[0].message.content
        parsed: dict[str, Any] = json.loads(raw_text)

        return ProposalPatch(
            id=str(parsed.get("id", "mistral_draft")),
            name=str(parsed.get("name", "Propuesta asistida por Mistral")),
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
