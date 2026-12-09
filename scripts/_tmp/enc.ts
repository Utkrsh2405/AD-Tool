import { PrismaClient } from "@prisma/client";
const p = new PrismaClient();
(async()=>{ console.log(JSON.stringify(await p.$queryRawUnsafe("select datname, pg_encoding_to_char(encoding) enc, datcollate from pg_database"))); await p.$disconnect();})();
