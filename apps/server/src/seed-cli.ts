import { seedAll } from './seed.js';
const force=process.argv.includes('--force');
const result=await seedAll(force);
for(const [key,report] of Object.entries(result))console.log(`${key}: ${report.id} · ${report.status} · ${report.sources?.length||0} sources`);
