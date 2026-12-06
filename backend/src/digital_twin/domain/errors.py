"""Excepciones de la capa de dominio."""


class DomainError(Exception):
    """Base de errores del dominio."""


class DomainValidationError(DomainError):
    """Entrada o configuración que viola reglas del dominio."""


class AssumptionOverrideNotFoundError(DomainValidationError):
    """El ajuste que se quiere quitar no está aplicado en el proyecto."""


class InvariantViolationError(DomainError):
    """Violación de un invariante físico o de comparación (ej. balance de viajes)."""


class CaseNotFoundError(DomainError):
    """Caso de estudio inexistente."""


class ExternalIntegrationError(DomainError):
    """Fallo controlado al consultar un servicio externo (Croma / Mistral)."""


class RateLimitedError(ExternalIntegrationError):
    """Se superó el límite de consultas permitido a un servicio externo."""

    def __init__(self, message: str, retry_after_s: float = 1.0) -> None:
        super().__init__(message)
        self.retry_after_s = retry_after_s


class AreaNotFoundError(CaseNotFoundError):
    """Zona preparada inexistente."""
