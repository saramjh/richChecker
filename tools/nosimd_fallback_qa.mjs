import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import fs from 'node:fs/promises'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'

const require = createRequire(path.join(os.homedir(), '.local/lib/node_modules/hyperframes/package.json'))
const puppeteer = require('puppeteer-core')
const root = process.cwd()
const expectedAssetHashes = {
  'js/vendor/mediapipe/wasm/vision_wasm_nosimd_internal.js': '3019218e99d08d95cf9710245e6785aeb68520cd703793e67ff1c583920d6345',
  'js/vendor/mediapipe/wasm/vision_wasm_nosimd_internal.wasm': '850d2d7b318c017e71c11b712947df65088e966de3453b9cdf263556d8ae47a6',
}
for (const [file, expected] of Object.entries(expectedAssetHashes)) {
  const hash = createHash('sha256').update(await fs.readFile(path.resolve(root, file))).digest('hex')
  assert.equal(hash, expected, `Unexpected npm fallback asset: ${file}`)
}
const server = createServer(async (req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname)
  const file = path.resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`)
  if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return }
  try {
    const data = await fs.readFile(file)
    const ext = path.extname(file).toLowerCase()
    const mime = ({'.html':'text/html; charset=utf-8','.js':'application/javascript','.mjs':'application/javascript','.wasm':'application/wasm','.task':'application/octet-stream','.json':'application/json','.css':'text/css','.png':'image/png','.svg':'image/svg+xml'})[ext] || 'application/octet-stream'
    res.writeHead(200, {'content-type':mime,'cache-control':'no-store'});res.end(data)
  } catch {res.writeHead(404);res.end('not found')}
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const base = `http://127.0.0.1:${server.address().port}`
let browser
try {
  browser=await puppeteer.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--no-sandbox']})
  for (const simulateNoSimd of [false,true]) {
    const page=await browser.newPage()
    const wasmAssets=[];const pageErrors=[]
    page.on('pageerror',e=>pageErrors.push(e.message))
    page.on('request',r=>{if(r.url().includes('/wasm/'))wasmAssets.push(r.url().split('/wasm/').pop())})
    await page.setRequestInterception(true)
    page.on('request',r=>{r.url().startsWith(base+'/')?r.continue():r.abort()})
    if(simulateNoSimd){
      await page.evaluateOnNewDocument(()=>{
        const orig=WebAssembly.instantiate
        WebAssembly.instantiate=function(source,...args){
          if(source instanceof Uint8Array&&source.byteLength<=50){return Promise.reject(new Error('QA_NO_SIMD'))}
          return orig.call(WebAssembly,source,...args)
        }
      })
    }
    await page.goto(base+'/',{waitUntil:'domcontentloaded',timeout:35000})
    await page.waitForFunction(()=>typeof ensureFaceLandmarker==='function',{timeout:25000})
    const result=await Promise.race([
      page.evaluate(async()=>{
        const {FilesetResolver}=await import('./js/vendor/mediapipe/vision_bundle.mjs')
        const fileset=await FilesetResolver.forVisionTasks('./js/vendor/mediapipe/wasm')
        const instance=await ensureFaceLandmarker()
        const img = new Image()
        img.src = './assets/people/caricature/lee-jae-yong.jpg'
        await img.decode()
        const scale = Math.min(1, 640 / Math.max(img.naturalWidth, img.naturalHeight))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1,Math.round(img.naturalWidth*scale))
        canvas.height = Math.max(1,Math.round(img.naturalHeight*scale))
        canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height)
        const detection=instance.detect(canvas)
        return {loader:fileset.wasmLoaderPath,binary:fileset.wasmBinaryPath,detectReady:typeof instance?.detect==='function',landmarkFaces:detection.faceLandmarks?.length ?? 0}
      }),
      new Promise((_,reject)=>setTimeout(()=>reject(new Error('QA_TIMED_OUT_LOADING_MODEL')),65000))
    ])
    const expected=simulateNoSimd?'vision_wasm_nosimd_internal':'vision_wasm_internal'
    assert(result.loader.includes(expected),JSON.stringify(result))
    assert(result.binary.includes(expected),JSON.stringify(result))
    assert(result.detectReady)
    assert(result.landmarkFaces >= 1,`Real-image face inference not proven: ${JSON.stringify(result)}`)
    assert(wasmAssets.some(x=>x===expected+'.js'),`Missing loader request for ${expected}`)
    assert(wasmAssets.some(x=>x===expected+'.wasm'),`Missing WASM request for ${expected}`)
    assert.deepEqual(pageErrors,[],`JavaScript errors: ${pageErrors.join('; ')}`)
    console.log(JSON.stringify({test:simulateNoSimd?'forced_no_SIMD':'native_SIMD',status:'PASS',detectReady:result.detectReady,facesDetected:result.landmarkFaces,assets:[...new Set(wasmAssets)],pageErrors:pageErrors.length}))
    await page.close()
  }
}finally{
  if(browser)await browser.close()
  await new Promise(resolve=>server.close(resolve))
}
