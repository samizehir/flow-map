import { json } from '../../lib/http.js';

// Any /api/* path without its own route.
export const onRequest = () => json({ error: 'Not found.' }, { status: 404 });
