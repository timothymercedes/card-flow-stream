const fs=require('fs');
const {PNG}=require('pngjs');
const {QRCodeReader,BinaryBitmap,HybridBinarizer,RGBLuminanceSource}=require('@zxing/library');
for(const width of [1280,390,360]){
 const png=PNG.sync.read(fs.readFileSync(`/tmp/browser/design-studios/${width}-qr.png`));
 const gray=new Uint8ClampedArray(png.width*png.height);
 for(let i=0;i<gray.length;i++)gray[i]=(png.data[i*4]+2*png.data[i*4+1]+png.data[i*4+2])/4;
 const text=new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(gray,png.width,png.height)))).getText();
 if(text!=='https://pullbidlive.com/seller/layout.review')throw new Error(text);
 console.log(width,png.width+'x'+png.height,text);
}
