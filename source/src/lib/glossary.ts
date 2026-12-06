/** One-sentence explanations for every bill term (spec 7.1 principle 4). General meaning only, no numbers. */
export const GLOSSARY: Record<string, { term: string; text: string }> = {
  fpa: { term: "FPA", text: "Fuel price adjustment: a later correction for what fuel actually cost to make electricity in an earlier month." },
  qta: { term: "QTA", text: "Quarterly tariff adjustment: a regulator-approved correction to the base rate, applied every quarter." },
  ed: { term: "Electricity duty", text: "A provincial tax charged as a share of your electricity cost." },
  gst: { term: "Sales tax", text: "General sales tax charged on your electricity bill, collected for the federal government." },
  muct: { term: "MUCT / KMC", text: "A municipal utility charge collected by K-Electric for the local government." },
  tv: { term: "TV fee", text: "The PTV licence fee collected through electricity bills." },
  sanctioned_load: { term: "Sanctioned load", text: "The maximum power (in kW) your connection is approved to draw at one time." },
  tariff: { term: "Tariff", text: "The rate category your connection is billed under, such as residential A-1." },
  arrears: { term: "Arrears", text: "Money left unpaid from earlier bills, carried into this one. A negative figure is a credit." },
  mf: { term: "Multiplying factor", text: "A number some meters' readings are multiplied by to get the actual units used." },
  units: { term: "Units", text: "Kilowatt-hours (kWh) of electricity used between the two meter readings." },
  subsidy: { term: "Subsidy", text: "A government discount on your bill. It reduces what you pay." },
  fixed: { term: "Fixed charge", text: "A monthly charge that doesn't depend on how many units you use." },
  surcharge: { term: "Surcharge", text: "An extra per-unit charge added by the government, such as for paying off power-sector debt." },
  meter_rent: { term: "Meter rent", text: "A small monthly fee for the meter installed at your home." },
  energy: { term: "Energy charge", text: "The cost of the units you used, at your tariff's per-unit rate." },
  income_tax: { term: "Income tax", text: "Advance income tax collected through the bill, usually when the bill is above a set amount." },
  late: { term: "After due date", text: "What you'll owe if you pay after the due date, including the late payment surcharge." },
};

export function glossaryFor(label: string, type?: string): { term: string; text: string } | null {
  const l = label.toLowerCase();
  if (/\bfpa\b|fca|fuel/.test(l)) return GLOSSARY.fpa;
  if (/\bqta\b|quarterly/.test(l)) return GLOSSARY.qta;
  if (/muct|kmc|municipal/.test(l)) return GLOSSARY.muct;
  if (/\btv\b|ptv/.test(l)) return GLOSSARY.tv;
  if (/\bed\b|duty/.test(l)) return GLOSSARY.ed;
  if (/gst|sales tax/.test(l)) return GLOSSARY.gst;
  if (/income tax|\bit\b/.test(l)) return GLOSSARY.income_tax;
  if (/subsid|relief/.test(l)) return GLOSSARY.subsidy;
  if (/meter rent|service rent/.test(l)) return GLOSSARY.meter_rent;
  if (/surcharge|phl/.test(l)) return GLOSSARY.surcharge;
  if (/fixed/.test(l)) return GLOSSARY.fixed;
  const byType: Record<string, keyof typeof GLOSSARY> = {
    fpa: "fpa", quarterly_adjustment: "qta", electricity_duty: "ed", gst: "gst", municipal_tax: "muct",
    subsidy: "subsidy", fixed: "fixed", surcharge: "surcharge", meter_rent: "meter_rent", energy: "energy", income_tax: "income_tax",
  };
  return type && byType[type] ? GLOSSARY[byType[type]] : null;
}
