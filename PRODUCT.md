# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary (confirmed 2026-12-05): an analyst on the client side (mall operator / real-estate developer such as Costanera Center, or its traffic consultant) working at a laptop or desktop to prepare a decision. They load a case, simulate a proposal against the base scenario, read the verdict, quantify the cost of delay (VPN range) and export an executive brief for their management or the authority. Not a traffic engineer; must understand results without jargon. Secondary: the same screen is occasionally shown in a meeting or to a hackathon jury (1280×720 projector).

## Product Purpose

Reproducible digital twin (Track 02, Hack Infra Futuro) that compares a base scenario and an intervention with exactly the same demand, measures total delay, queues per access and completed/pending trips, detects queue spillback to the previous segment, links public evidence (Croma) and drafts proposals (Mistral), and translates the result into a regulatory-risk / cost-of-delay range for B2B and B2B2G decisions. Success: the analyst can tell in seconds whether the proposal lowers congestion or just moves it, and can defend that with sourced numbers.

## Positioning

Same-demand comparison with an explicit balance check (completados + pendientes == solicitados), spillback detection on a real OSM-snapped network, and every figure labeled by provenance (observado / publicado / estimado / supuesto). Traffic result and money (VPN range) in one flow.

## Operating Context

Guided flow confirmed by the user: Caso → Simular → Leer veredicto → Costo del atraso (VPN) → Evidencia y brief. Cases: Escenario 1 Andrés Bello–Nueva Tajamar, Escenario 2 Holanda–Hospital Metropolitano; context layers include stop PC207 (Red Movilidad). Backend FastAPI on :8000; offline fallback map style when remote tiles fail.

## Capabilities and Constraints

- Stack: React 19, Vite 8, Tailwind 4, MapLibre GL 6, Recharts. Modern CSS allowed with graceful fallback (last 2 versions of evergreen browsers).
- MapLibre 6 must keep `setWorkerUrl(...?url)` and the inline `position:absolute; inset:0` map container.
- Must keep: provenance badges, visible balance check, human confirmation before using a Mistral draft, PC207 marker, offline map fallback, and the texts validated by `scripts/smoke_browser.mjs` (or update the script if buttons change).
- Mistral never computes metrics; Croma never stands in for UOCT counts.

## Brand Commitments

None yet (confirmed). Rodolfo will produce the brand manual later; all brand values must live in CSS tokens so they can be swapped.

## Evidence on Hand

Real case JSON in `cases/`, Croma cache, PC207 stop card, simulation and VPN outputs from the backend. No testimonials, customers or benchmarks may be invented.

## Product Principles

1. Verdict first: does the proposal reduce delay without moving the queue elsewhere?
2. Every number carries unit, provenance and, for money, a range — never a falsely precise point.
3. Same demand or no comparison: the balance is always visible.
4. One clear next step at a time; nothing essential hidden in hover.
5. Proposals are drafts until a human confirms.

## Accessibility & Inclusion

WCAG 2.2 AA: 4.5:1 text, 3:1 non-text, 24px targets, focus not obscured, never color as the only channel (map states also carry labels/patterns).

## Interacción v3 (mesa de trabajo)
Persona no técnica: una sola pantalla map-first. Entrada primaria en lenguaje natural (Inkling 2 Mini redacta texto; Mistral solo lee PDF/imágenes); la IA nunca calcula cifras y todo borrador exige confirmación humana antes de simular. Respuesta en orden: ¿mejora o empeora?, ¿cuánto?, ¿dónde se forma la fila?, ¿a quién afecta?, ¿cuánto cuesta esperar?, ¿qué tan confiable?
