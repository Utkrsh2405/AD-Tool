import { PrismaClient } from "@prisma/client";
const p = new PrismaClient();
(async()=>{ const xs=await p.product.findMany({where:{title:{startsWith:"Teal Printed Running"}},include:{store:true}}); console.log(JSON.stringify(xs.map(x=>[x.id,x.store.orgId,x.status]))); const o=await p.organization.findMany({select:{id:true,name:true}}); console.log(JSON.stringify(o)); await p.$disconnect();})();
