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

import { pictureWidthFor, sizedReference, sizedWidth, sizablePath, smallerPicturesAllowed } from './storageMedia';
describe('smaller picture copies', () => {
  it('stay off on the published site until the resizing cost is confirmed, and on in previews', () => {
    for (const host of ['pullbidlive.com', 'www.pullbidlive.com', 'card-flow-stream.lovable.app', 'project--c81c8301-d89c-4830-8ab7-06f678968bc1.lovable.app', '', 'id-preview--x.evil.example']) expect(smallerPicturesAllowed(host)).toBe(false);
    for (const host of ['id-preview--c81c8301-d89c-4830-8ab7-06f678968bc1.lovable.app', 'project--c81c8301-d89c-4830-8ab7-06f678968bc1-dev.lovable.app', 'localhost']) expect(smallerPicturesAllowed(host)).toBe(true);
    expect(smallerPicturesAllowed(null)).toBe(false);
  });
  it('picks the smallest offered width that stays sharp, and the original for large places', () => {
    expect(pictureWidthFor(40, 40, 1)).toBe(96);
    expect(pictureWidthFor(40, 40, 3)).toBe(240);
    expect(pictureWidthFor(160, 213, 2)).toBeNull();
    expect(pictureWidthFor(160, 213, 1)).toBe(480);
    expect(pictureWidthFor(600, 400, 1)).toBeNull();
  });
  it('gives the original when the place has no size of its own', () => {
    expect(pictureWidthFor(0, 0, 2)).toBeNull();
    expect(pictureWidthFor(Number.NaN, 0, 2)).toBeNull();
  });
  it('uses the longer side so a cropped wide picture stays sharp', () => { expect(pictureWidthFor(20, 120, 1)).toBe(240); });
  it('accepts only the offered widths', () => {
    expect(sizedWidth('240')).toBe(240); expect(sizedWidth('241')).toBeNull(); expect(sizedWidth(null)).toBeNull(); expect(sizedWidth('')).toBeNull();
  });
  it('asks for a copy only of stored still pictures', () => {
    expect(sizedReference('/api/storage-media?bucket=avatars&path=u%2Fa.jpg', 96)).toBe('/api/storage-media?bucket=avatars&path=u%2Fa.jpg&w=96');
    expect(sizedReference('/api/storage-media?bucket=avatars&path=u%2Fa.gif', 96)).toBe('/api/storage-media?bucket=avatars&path=u%2Fa.gif');
    expect(sizedReference('/api/storage-media?kind=archive&id=x&slot=0', 96)).toBe('/api/storage-media?kind=archive&id=x&slot=0');
    expect(sizedReference('/api/storage-media?kind=vault&id=x&slot=image_url', 240)).toBe('/api/storage-media?kind=vault&id=x&slot=image_url&w=240');
    expect(sizedReference('https://images.example/a.jpg', 96)).toBe('https://images.example/a.jpg');
    expect(sizedReference('/api/storage-media?bucket=avatars&path=u%2Fa.jpg', null)).toBe('/api/storage-media?bucket=avatars&path=u%2Fa.jpg');
    expect(sizablePath('u/a.PNG')).toBe(true); expect(sizablePath('u/a.mp4')).toBe(false);
  });
});
