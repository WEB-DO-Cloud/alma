// @vitest-environment jsdom
import { act } from "react";
<<<<<<< ours
import { expect, it } from "vitest";
import { recordMessageSent } from "./GitHubStarPrompt";
=======
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  recordMessageSent,
  resetStarPromptSessionForTests,
  STAR_PROMPT_DISMISSED_KEY,
  STAR_PROMPT_SENT_KEY,
} from "./github-star-prompt";
>>>>>>> theirs

it("does not ask for a GitHub star", async () => {
  for (let i = 0; i < 8; i++) await act(async () => recordMessageSent());
  expect(document.querySelector('[aria-label="Star on GitHub"]')).toBeNull();
  expect(document.body.innerHTML).not.toContain("github.com/elie222/rakazo");
});
