// Ejecutar con: pnpm test   (usa el runner integrado de Node >= 23, sin dependencias)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, fallbackMessage, parseApiError, readApiError } from './httpError.ts';

function problem(body: Record<string, unknown>): string {
    return JSON.stringify(body);
}

describe('parseApiError', () => {
    it('usa el campo detail de un ProblemDetail', () => {
        const error = parseApiError(409, problem({
            type: 'about:blank', title: 'Conflict', status: 409,
            detail: 'Email already registered', instance: '/auth/register',
        }));

        assert.ok(error instanceof ApiError);
        assert.ok(error instanceof Error);
        assert.equal(error.status, 409);
        assert.equal(error.message, 'Email already registered');
        assert.deepEqual(error.fieldErrors, {});
    });

    it('añade los errores de validación por campo', () => {
        const error = parseApiError(400, problem({
            status: 400, detail: 'Validation failed',
            errors: { email: 'must be a well-formed email address', password: 'size must be between 8 and 100' },
        }));

        assert.equal(error.message,
            'Validation failed: email: must be a well-formed email address; password: size must be between 8 and 100');
        assert.deepEqual(error.fieldErrors, {
            email: 'must be a well-formed email address',
            password: 'size must be between 8 and 100',
        });
    });

    it('ignora valores de errors que no son texto', () => {
        const error = parseApiError(400, problem({ detail: 'Validation failed', errors: { a: 1, b: null, c: 'bad' } }));

        assert.deepEqual(error.fieldErrors, { c: 'bad' });
        assert.equal(error.message, 'Validation failed: c: bad');
    });

    it('acepta el formato de error por defecto de Spring Boot', () => {
        assert.equal(parseApiError(500, problem({ status: 500, error: 'Internal Server Error', message: 'Boom' })).message, 'Boom');
        assert.equal(parseApiError(500, problem({ status: 500, error: 'Internal Server Error', message: '' })).message,
            'Internal Server Error');
    });

    it('usa un mensaje por código si el JSON no trae texto', () => {
        assert.equal(parseApiError(404, problem({ status: 404 })).message, 'Recurso no encontrado');
        assert.equal(parseApiError(403, '[]').message, 'No tienes permisos para esta acción');
    });

    it('usa un mensaje por código si el cuerpo está vacío', () => {
        const error = parseApiError(502, '');

        assert.equal(error.status, 502);
        assert.equal(error.message, 'Un servicio externo no respondió, inténtalo de nuevo');
    });

    it('conserva texto plano corto', () => {
        assert.equal(parseApiError(429, 'Rate limit exceeded').message, 'Rate limit exceeded');
    });

    it('descarta páginas HTML y textos muy largos', () => {
        assert.equal(parseApiError(503, '<html><body>Bad gateway</body></html>').message,
            'Servicio no disponible, inténtalo de nuevo');
        assert.equal(parseApiError(500, 'x'.repeat(301)).message, 'Error del servidor');
    });
});

describe('fallbackMessage', () => {
    it('cubre códigos sin mensaje propio', () => {
        assert.equal(fallbackMessage(504), 'Error del servidor');
        assert.equal(fallbackMessage(418), 'Error HTTP 418');
    });
});

describe('readApiError', () => {
    it('lee el cuerpo de una Response', async () => {
        const res = new Response(problem({ status: 404, detail: 'Vehicle not found: 42' }), {
            status: 404, headers: { 'Content-Type': 'application/problem+json' },
        });

        const error = await readApiError(res);

        assert.equal(error.status, 404);
        assert.equal(error.message, 'Vehicle not found: 42');
    });

    it('no falla si el cuerpo ya se consumió', async () => {
        const res = new Response('ya leído', { status: 500 });
        await res.text();

        const error = await readApiError(res);

        assert.equal(error.status, 500);
        assert.equal(error.message, 'Error del servidor');
    });
});
