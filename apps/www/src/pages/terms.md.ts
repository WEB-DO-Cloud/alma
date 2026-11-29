import type { APIRoute } from "astro";
import { markdownResponse } from "../agent-content";

const TERMS_MARKDOWN = `# Terms

These terms cover use of the ALMA mobile app, an ALMA service that we host, and alma.com.do.

The full terms are at https://alma.com.do/terms/.
`;

export const GET: APIRoute = ({ request }) => markdownResponse(TERMS_MARKDOWN, request.method);
