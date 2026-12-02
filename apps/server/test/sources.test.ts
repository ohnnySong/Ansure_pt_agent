import test from 'node:test';
import assert from 'node:assert/strict';
import { validateOfficialUrl } from '../src/sources.js';

test('general agents accept arbitrary public HTTPS research sources',()=>{
  assert.equal(validateOfficialUrl('ct','https://example.com/medical-device-report').hostname,'example.com');
  assert.equal(validateOfficialUrl('depression-drug','https://api.fda.gov/device/510k.json').hostname,'api.fda.gov');
  assert.throws(()=>validateOfficialUrl('ct','http://api.fda.gov/device/510k.json'));
});

test('source URLs reject credentials and local or private network targets',()=>{
  assert.throws(()=>validateOfficialUrl('ct','https://api.fda.gov@example.com/'));
  assert.throws(()=>validateOfficialUrl('ct','https://user:pass@example.com/report'));
  for(const url of ['https://localhost/report','https://127.0.0.1/report','https://10.0.0.4/report','https://192.168.1.8/report','https://[::1]/report'])assert.throws(()=>validateOfficialUrl('ct',url));
});
