import test from 'node:test'
import assert from 'node:assert/strict'
import {sample,vector} from '../lib/flow.ts'
const path=[{lat:12,lon:179,time:'2025-01-01T00:00Z',wind_kt:12},{lat:14,lon:-179,time:'2025-01-01T06:00Z',wind_kt:24}]
test('Time, strength and antimeridian',()=>{
 const p=sample(path,Date.parse('2025-01-01T03:00Z'))
 assert.equal(p.wind_kt,18);assert.equal(p.lon,-180);assert.equal(p.lat,13)
})
test('Missing wind stays missing',()=>assert.equal(sample([path[0],{...path[1],wind_kt:null}],Date.parse('2025-01-01T03:00Z')).wind_kt,null))
test('Bilinear eastward flow from west',()=>{
 const p=[10,20,30,40].map(wind_kmh=>({wind_kmh,wind_direction_deg:270}))
 assert.equal(vector(p,2,.5,.5)[0],25)
 assert.equal(vector([],2,.5,.5),null)
})

import {kmCircleRing} from '../lib/scales.ts'
test('Geodesic historical error circle',()=>{
 const ring=kmCircleRing(18,89,211.7)
 assert.ok(Math.abs(ring[0][1]-18-211.7/111.195)<0.001)
 assert.deepEqual(ring[0],ring.at(-1))
})