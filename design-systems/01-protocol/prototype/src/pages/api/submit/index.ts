import type { APIRoute } from 'astro';
import { handleSubmitToolGet, handleSubmitToolPost } from '../../../lib/submit-tool-handler';

export const prerender = false;

export const GET: APIRoute = handleSubmitToolGet;
export const POST: APIRoute = handleSubmitToolPost;
