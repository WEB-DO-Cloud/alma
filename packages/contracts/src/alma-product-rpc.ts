import { oc } from "@orpc/contract";
import * as z from "zod";
import { GoogleOAuthViewSchema } from "./google-oauth.js";
import { Id } from "./ids.js";

export const almaProductRpc = {
  googleOAuth: {
    get: oc.output(GoogleOAuthViewSchema),
    save: oc
      .input(
        z.object({
          organizationId: Id,
          clientId: z.string().max(300),
          clientSecret: z.string().max(4000),
        }),
      )
      .output(GoogleOAuthViewSchema),
    remove: oc.input(z.object({ organizationId: Id })).output(GoogleOAuthViewSchema),
    test: oc.input(z.object({ organizationId: Id })).output(z.object({ ok: z.literal(true) })),
  },
  notifyPolicy: {
    get: oc.output(
      z.object({
        channel: z.enum(["push", "in_app", "both"]),
        quietStartMinute: z.number().int().nullable(),
        quietEndMinute: z.number().int().nullable(),
      }),
    ),
    update: oc
      .input(
        z.object({
          channel: z.enum(["push", "in_app", "both"]),
          quietStartMinute: z.number().int().min(0).max(1439).nullable(),
          quietEndMinute: z.number().int().min(0).max(1439).nullable(),
        }),
      )
      .output(z.object({ ok: z.literal(true) })),
  },
  sendUndo: {
    get: oc.output(
      z.object({ seconds: z.union([z.literal(0), z.literal(10), z.literal(30), z.literal(60)]) }),
    ),
    update: oc
      .input(
        z.object({ seconds: z.union([z.literal(0), z.literal(10), z.literal(30), z.literal(60)]) }),
      )
      .output(z.object({ ok: z.literal(true) })),
  },
  digest: {
    get: oc.output(
      z.object({
        enabled: z.boolean(),
        weekly: z.boolean(),
        minuteOfDay: z.number().int(),
        channel: z.literal("app_and_push"),
        issues: z.array(
          z.object({
            kind: z.enum(["daily", "weekly"]),
            localDate: z.string(),
            draftCount: z.number().int(),
            reminderCount: z.number().int(),
          }),
        ),
      }),
    ),
    update: oc
      .input(
        z.object({
          enabled: z.boolean(),
          weekly: z.boolean(),
          minuteOfDay: z.number().int().min(0).max(1439),
        }),
      )
      .output(z.object({ ok: z.literal(true) })),
  },
  monthlyReport: {
    get: oc.input(z.object({ month: z.string().optional() })).output(
      z.object({
        lines: z.array(z.object({ key: z.string(), label: z.string(), value: z.string() })),
        practice: z.string().nullable(),
        clients: z.array(
          z.object({
            label: z.string(),
            lines: z.array(z.object({ key: z.string(), label: z.string(), value: z.string() })),
          }),
        ),
      }),
    ),
    admin: oc.input(z.object({ month: z.string().optional() })).output(
      z.object({
        lines: z.array(z.object({ key: z.string(), label: z.string(), value: z.string() })),
        practice: z.string().nullable(),
        clients: z.array(
          z.object({
            label: z.string(),
            lines: z.array(z.object({ key: z.string(), label: z.string(), value: z.string() })),
          }),
        ),
      }),
    ),
  },
  referralShare: {
    get: oc.output(z.object({ url: z.string().nullable(), text: z.string() })),
  },
};
