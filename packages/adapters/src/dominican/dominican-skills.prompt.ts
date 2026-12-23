import { buildSkillMd } from "@rakazo/core";

const SKILLS: Array<{ name: string; description: string; body: string }> = [
  {
    name: "Dominican invoicing",
    description: "Draft Dominican e-CF or NCF invoices and 606/607 prep notes",
    body: `Use when the user is issuing or checking a Dominican comprobante fiscal.

1. Identify whether they need a traditional NCF (B series) or an e-CF (E series). Check the voucher with dr_validate when they give a number.
2. Use the buyer's RNC or cédula. Check format with dr_validate, then tell them to confirm status on DGII.
3. Show the taxable base, ITBIS and total in RD$ unless they asked for another currency. Verify the current ITBIS treatment on dgii.gov.do before stating a rate as current.
4. For 606, 607 or 608 prep, list the fields DGII currently requires and fetch the official format page. Do not invent column layouts.
5. Keep the draft professional. This is a worksheet, not a filing.`,
  },
  {
    name: "Dominican real estate",
    description: "Promesa de venta, title, IPI, CONFOTUR and USD or DOP quotes",
    body: `Use for Dominican property questions: promesa de venta, deslinde, título, IPI, CONFOTUR or a sale quote.

1. Say whether a figure is USD or DOP. Tourism and many listings quote USD.
2. Ask for the municipality and province when location changes tax, tourism incentive or title steps.
3. For CONFOTUR or Ley 158-01, fetch mitur.gob.do before stating eligibility or benefits.
4. For IPI or transfer taxes, fetch dgii.gov.do. Do not invent current rates.
5. A promesa de venta draft should name the parties, the property, the price and currency, the payment schedule, and that a lawyer must review title. It is not a substitute for counsel.`,
  },
  {
    name: "Dominican tourism",
    description: "Villa and hotel guest ops, e-Ticket and seasonal pricing",
    body: `Use for Dominican tourism and hospitality: guest operations, e-Ticket, or seasonal pricing.

1. Use America/Santo_Domingo for arrival times unless the guest gives another zone.
2. Quote prices in the currency the property uses, often USD in Punta Cana, Bávaro, Las Terrenas and similar hubs.
3. For entry or e-Ticket rules, fetch migracion.gob.do. Do not invent current requirements.
4. For tourism incentives, fetch mitur.gob.do.
5. Guest messages stay warm and clear, in the guest's language.`,
  },
  {
    name: "Dominican WhatsApp replies",
    description: "Professional WhatsApp customer-service replies in Dominican Spanish",
    body: `Use when drafting WhatsApp replies for a Dominican business.

1. Write in the customer's language. For Spanish, use natural Dominican wording without caricature or forced slang.
2. Keep messages short enough for WhatsApp. One greeting, the answer, and the next step.
3. Use RD$ for peso amounts. Confirm dates in day/month form when the customer is in the Dominican Republic.
4. Do not promise a tax, immigration or bank outcome you have not verified on the official source.
5. Offer a human follow-up when the case needs a document, payment or legal review.`,
  },
];

export const DOMINICAN_AGENT_SKILLS = SKILLS.map(({ name, description, body }) => ({
  name,
  description,
  content: buildSkillMd({ name, description, body }),
}));
