type DominicanBank = {
  name: string;
  kind: "bank" | "association" | "network" | "wallet";
};

const DOMINICAN_BANKS: readonly DominicanBank[] = [
  { name: "Banreservas", kind: "bank" },
  { name: "Banco Popular Dominicano", kind: "bank" },
  { name: "BHD", kind: "bank" },
  { name: "Scotiabank", kind: "bank" },
  { name: "Asociación Popular de Ahorros y Préstamos (APAP)", kind: "association" },
];

const DOMINICAN_PAYMENT_METHODS: readonly { name: string; note: string }[] = [
  { name: "LBTR", note: "BCRD real-time gross settlement for high-value transfers." },
  { name: "ACH", note: "Clearing house transfers between participating banks." },
  { name: "Pagos al Instante BCRD", note: "Instant payments operated with Banco Central." },
  { name: "Azul", note: "Card acquiring network widely used by Dominican merchants." },
  { name: "CardNET", note: "Card acquiring network widely used by Dominican merchants." },
  { name: "tPago", note: "Mobile bill-pay and top-up network." },
  { name: "Qik", note: "Digital wallet and payments app used in the Dominican Republic." },
  {
    name: "Cash and USD",
    note: "Cash DOP is common. Tourism and real estate often quote USD; say which currency a figure is in.",
  },
];

export function dominicanBankingReference() {
  return {
    banks: DOMINICAN_BANKS,
    paymentMethods: DOMINICAN_PAYMENT_METHODS,
    note: "Product names and availability change. Confirm current services with the institution or Banco Central when the answer depends on them.",
  };
}
