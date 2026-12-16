export const DOP_PER_USD = 60;

/** Dominican pesos and whole dollars, rounded up, from a USD amount in cents. */
export function formatDopUsd(cents: number): { dop: string; usd: string } {
  const dop = Math.ceil((cents * DOP_PER_USD) / 100);
  const usd = Math.ceil(cents / 100);
  const format = (value: number) => new Intl.NumberFormat("en-US").format(value);
  return { dop: `RD$${format(dop)}`, usd: `US$${format(usd)}` };
}
