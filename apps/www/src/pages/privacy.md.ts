import type { APIRoute } from "astro";
import { markdownResponse } from "../agent-content";

const PRIVACY_MARKDOWN = `# Privacy

This policy explains how ALMA INTELIGENCIA, S.R.L. handles personal information when you use the ALMA mobile app, an ALMA service that we host, or alma.com.do.

The full policy is at https://alma.com.do/privacy/.
`;

export const GET: APIRoute = ({ request }) => markdownResponse(PRIVACY_MARKDOWN, request.method);
