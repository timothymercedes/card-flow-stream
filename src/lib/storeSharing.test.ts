import {describe,it,expect,vi} from 'vitest';
import {shareStoreLink,verifiedStoreAlias} from './storeSharing';
import {canonicalStoreUrl} from './designStudio';
import {buildShareUrl} from './shareEntity';
describe('public store share/alias contract',()=>{
 it('shares the same permanent public URL even from preview',()=>{expect(buildShareUrl({kind:'storefront',username:'owner.one'})).toBe(canonicalStoreUrl('owner.one'));expect(canonicalStoreUrl('owner.one')).not.toBe(canonicalStoreUrl('other'));});
 it('uses native share on phones',async()=>{const share=vi.fn().mockResolvedValue(undefined),copy=vi.fn();expect(await shareStoreLink({share,copy},'Store',canonicalStoreUrl('owner'))).toBe('shared');expect(share).toHaveBeenCalledWith({title:'Store',url:'https://pullbidlive.com/seller/owner'});expect(copy).not.toHaveBeenCalled();});
 it('copies on desktop or failed native share',async()=>{const copy=vi.fn().mockResolvedValue(undefined);expect(await shareStoreLink({copy},'Store','public')).toBe('copied');expect(await shareStoreLink({copy,share:vi.fn().mockRejectedValue(new Error('unsupported'))},'Store','public')).toBe('copied');expect(copy).toHaveBeenCalledWith('public');});
 it('does not copy after user cancellation',async()=>{const copy=vi.fn();expect(await shareStoreLink({copy,share:vi.fn().mockRejectedValue(new DOMException('dismissed','AbortError'))},'Store','public')).toBe('cancelled');expect(copy).not.toHaveBeenCalled();});
 it('surfaces copy failure instead of success',async()=>{await expect(shareStoreLink({copy:vi.fn().mockRejectedValue(new Error('denied'))},'Store','public')).rejects.toThrow('denied');});
 it('maps former username only to the verified current store owner',()=>{expect(verifiedStoreAlias('old','new',[{id:'owner',username:'new'}])).toBe('new');});
 it('refuses cyclic, dangling or misdirected alias targets',()=>{expect(verifiedStoreAlias('old','old',[{id:'owner',username:'old'}])).toBeNull();expect(verifiedStoreAlias('old','new',[])).toBeNull();expect(verifiedStoreAlias('old','new',[{id:'other',username:'wrong'}])).toBeNull();});
});