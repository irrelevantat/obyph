/** Calls back once per new video frame until the returned function is called. */
export const onVideoFrames = (video: HTMLVideoElement, callback: () => void): (() => void) => {
  let running = true
  let lastTime = -1
  // Older Firefox versions lack it.
  const byFrame =
    typeof (video as Partial<HTMLVideoElement>).requestVideoFrameCallback === 'function'
  const schedule = () => {
    if (!running) return
    if (byFrame) video.requestVideoFrameCallback(step)
    else requestAnimationFrame(step)
  }
  const step = () => {
    if (!running) return
    // Without the video callback, the display can be faster than the camera.
    if (byFrame || video.currentTime !== lastTime) {
      lastTime = video.currentTime
      if (video.videoWidth > 0) callback()
    }
    schedule()
  }
  schedule()
  return () => {
    running = false
  }
}
