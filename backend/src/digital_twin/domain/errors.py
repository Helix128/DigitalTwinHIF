"""Excepciones de la capa de dominio."""


class DomainError(Exception):
    """Base de errores del dominio."""


class DomainValidationError(DomainError):
    """Entrada o configuración que viola reglas del dominio."""


class InvariantViolationError(DomainError):
    """Violación de un invariante físico o de comparación (ej. balance de viajes)."""


class CaseNotFoundError(DomainError):
    """Caso de estudio inexistente."""


class ExternalIntegrationError(DomainError):
    """Fallo controlado al consultar un servicio externo (Croma / Mistral)."""
