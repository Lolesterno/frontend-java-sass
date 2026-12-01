/**
 * Errores HTTP del backend.
 *
 * Los servicios responden en formato RFC 7807 (application/problem+json):
 *   { "status": 409, "title": "Conflict", "detail": "Email already registered", "instance": "/auth/register" }
 * y, en errores de validación, con el detalle por campo en `errors`:
 *   { "status": 400, "detail": "Validation failed", "errors": { "email": "must be a well-formed email address" } }
 */
export class ApiError extends Error {
    readonly status: number;
    readonly fieldErrors: Record<string, string>;

    constructor(status: number, message: string, fieldErrors: Record<string, string> = {}) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.fieldErrors = fieldErrors;
    }
}

const FALLBACK_MESSAGES: Record<number, string> = {
    400: 'Solicitud no válida',
    401: 'No autorizado',
    403: 'No tienes permisos para esta acción',
    404: 'Recurso no encontrado',
    409: 'La operación entra en conflicto con el estado actual',
    429: 'Demasiadas solicitudes, inténtalo en unos segundos',
    502: 'Un servicio externo no respondió, inténtalo de nuevo',
    503: 'Servicio no disponible, inténtalo de nuevo',
};

export function fallbackMessage(status: number): string {
    return FALLBACK_MESSAGES[status] ?? (status >= 500 ? 'Error del servidor' : `Error HTTP ${status}`);
}

function asString(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function asFieldErrors(value: unknown): Record<string, string> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const result: Record<string, string> = {};
    for (const [field, message] of Object.entries(value)) {
        const text = asString(message);
        if (text) result[field] = text;
    }
    return result;
}

/** Construye el error a partir del cuerpo ya leído de una respuesta no exitosa. */
export function parseApiError(status: number, body: string): ApiError {
    let json: unknown;
    try {
        json = body ? JSON.parse(body) : undefined;
    } catch {
        json = undefined;
    }

    if (json && typeof json === 'object' && !Array.isArray(json)) {
        const data = json as Record<string, unknown>;
        const fieldErrors = asFieldErrors(data.errors);
        const fields = Object.entries(fieldErrors).map(([field, message]) => `${field}: ${message}`);
        // ProblemDetail usa `detail`; las respuestas de error por defecto de Spring Boot usan `message`/`error`.
        const base = asString(data.detail) ?? asString(data.message) ?? asString(data.error) ?? fallbackMessage(status);
        const message = fields.length > 0 ? `${base}: ${fields.join('; ')}` : base;
        return new ApiError(status, message, fieldErrors);
    }
    if (json !== undefined) {
        // JSON válido pero sin forma de error (array, número...): solo sirve si es un texto.
        return new ApiError(status, asString(json) ?? fallbackMessage(status));
    }

    // Texto plano corto (p. ej. un mensaje del gateway); se descartan páginas HTML de proxies.
    const text = body.trim();
    if (text && text.length <= 300 && !text.startsWith('<')) {
        return new ApiError(status, text);
    }
    return new ApiError(status, fallbackMessage(status));
}

/** Lee el cuerpo de una respuesta no exitosa y devuelve un ApiError con un mensaje legible. */
export async function readApiError(res: Response): Promise<ApiError> {
    let body = '';
    try {
        body = await res.text();
    } catch {
        // cuerpo ilegible: se usa el mensaje por defecto del código
    }
    return parseApiError(res.status, body);
}
