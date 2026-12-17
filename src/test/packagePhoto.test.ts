import { describe,it,expect } from 'vitest';
import { maskPackagePixels, packagePhotoInput, packagePhotoRegionsValid } from '../lib/packagePhoto';
describe('whole-package buyer photo',()=>{
 it('covers only the selected label; package pixels remain clear',()=>{
  const data=new Uint8Array(10*10*4).fill(220);
  const original=data.slice();maskPackagePixels(data,10,10,[{x:0.2,y:0.2,width:0.3,height:0.3}]);
  expect([...data.slice((2*10+2)*4,(2*10+2)*4+4)]).toEqual([12,12,12,255]);
  expect(data.slice(0,8)).toEqual(original.slice(0,8));
  expect(data.slice((6*10+6)*4,(6*10+6)*4+4)).toEqual(original.slice((6*10+6)*4,(6*10+6)*4+4));
 });
 it('covers every selected private region, including edge pixels',()=>{
  const data=new Uint8Array(4*4*4).fill(200);maskPackagePixels(data,4,4,[{x:0,y:0,width:0.25,height:0.25},{x:0.75,y:0.75,width:0.25,height:0.25}]);
  expect(data[0]).toBe(12);expect(data[60]).toBe(12);expect(data[20]).toBe(200);
 });
 it('refuses out-of-frame masks and missing privacy confirmation',()=>{
  expect(packagePhotoRegionsValid([{x:0.9,y:0,width:0.2,height:0.1}])).toBe(false);
  expect(()=>maskPackagePixels(new Uint8Array(16),2,2,[])).toThrow();
  expect(packagePhotoInput.safeParse({evidenceId:'a0000000-0000-4000-8000-000000000001',original:'data:image/jpeg;base64,AA',stamped:'data:image/jpeg;base64,AA',regions:[{x:0,y:0,width:0.1,height:0.1}],privacyConfirmed:false}).success).toBe(false);
 });
});
