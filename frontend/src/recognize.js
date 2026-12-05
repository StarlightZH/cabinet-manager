/**
 * 拍照识别的前端入口：缩图 + 送去服务端跑 OCR。
 *
 * 识别在 NAS 上跑（RapidOCR），手机只负责压图上传。照片本来就要存进
 * 自己的 NAS，所以多送一次给同一台机器不算新的风险；反过来，
 * 把模型塞进浏览器要 15MB 首屏下载，在 iPhone 上还慢，不值得。
 */
import { api } from './api.js'

/**
 * 缩到长边 1280 再送去识别。
 * 手机直出 4~6MB，传上去慢、识别也慢（实测 4000px 的原图要 2.2 秒，
 * 1280 只要 0.77 秒），而 OCR 用不到那么多像素。
 */
export async function shrink(file, max = 1280, quality = 0.9) {
  try {
    // imageOrientation 让竖拍的照片不会被浏览器当成横的
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
    if (scale === 1) return file

    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * scale)
    canvas.height = Math.round(bmp.height * scale)
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height)

    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', quality))
    if (!blob) return file
    return new File([blob], 'shot.jpg', { type: 'image/jpeg' })
  } catch {
    return file // 老浏览器没有 createImageBitmap，用原图也能跑，只是慢
  }
}

/**
 * 识别一张图。返回 { engine, ms, loadMs, texts, fields }，失败时抛错由调用方展示。
 */
export async function recognize(input) {
  if (!input) return null
  const file = await shrink(input)
  return api.recognize(file)
}
