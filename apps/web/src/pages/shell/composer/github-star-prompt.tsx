// ALMA never asks for a GitHub star. Keep this hook so the composer send path stays
// aligned with upstream; recordMessageSent is a no-op.
export function recordMessageSent(): void {}

export function resetStarPromptSessionForTests() {}
