import { PrismaClient } from "@prisma/client";
const p = new PrismaClient();
(async()=>{
  const r = await p.automationRule.deleteMany({ where: { managedKey: { startsWith: "demo-stoploss" } } });
  const sys = await p.productSet.findMany({ where: { isSystemStoploss: true } });
  for (const s of sys) await p.productSetMember.deleteMany({ where: { productSetId: s.id } });
  await p.stoplossExemption.deleteMany({});
  console.log(r.count, sys.length);
  await p.$disconnect();
})();
