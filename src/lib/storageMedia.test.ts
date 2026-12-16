import {describe,it,expect} from 'vitest';
import {storageRef,orderParticipant,requestedRange,recordMediaReference} from './storageMedia';
describe('private media reference boundaries',()=>{
 it('rejects foreign backend objects rather than sending credentials there',()=>expect(storageRef('https://other.test/storage/v1/object/public/vault-images/a/b.png','https://ours.test')).toBeNull());
 it('rejects traversal and non-media buckets',()=>{
  expect(storageRef('https://ours.test/storage/v1/object/public/vault-images/a/%2e%2e/b.png','https://ours.test')).toBeNull();
  expect(storageRef('https://ours.test/storage/v1/object/public/id-documents/a/b.png','https://ours.test')).toBeNull();
 });
 it('strips bearer signing tokens and returns only an object reference',()=>expect(storageRef('https://ours.test/storage/v1/object/sign/vault-images/a/b.png?token=private','https://ours.test')).toEqual({bucket:'vault-images',path:'a/b.png'}));
 it('order snapshots allow only the actual buyer or seller without a staff association',()=>{
  const o={buyer_id:'buyer',seller_id:'seller'};
  expect(orderParticipant('buyer',o)).toBe(true);expect(orderParticipant('seller',o)).toBe(true);expect(orderParticipant('other',o)).toBe(false);expect(orderParticipant(null,o)).toBe(false);
 });
 it('supports bounded video ranges and rejects multiple ranges',()=>{
  expect(requestedRange('bytes=5-20',10)).toEqual({start:5,end:9});expect(requestedRange('bytes=-4',10)).toEqual({start:6,end:9});expect(requestedRange('bytes=10-',10)).toBe(false);expect(requestedRange('bytes=0-2,4-6',10)).toBe(false);
 });
 it('sharing uses record identifiers without a stored signed URL',()=>expect(recordMediaReference('vault','card')).toBe('/api/storage-media?kind=vault&id=card&slot=image_url'));
});
