import { parseCameraCaps, parseCameraValues, type CameraCaps, type CameraValues } from './settings'

// getCapabilities is missing in some browsers.
export const readCaps = (track: MediaStreamTrack | undefined): CameraCaps =>
  parseCameraCaps((track as Partial<MediaStreamTrack> | undefined)?.getCapabilities?.())

export const readValues = (track: MediaStreamTrack | undefined): CameraValues =>
  parseCameraValues(track?.getSettings())

/** Applies size and frame rate plus the night mode camera controls the device supports. */
export const applyCamera = async (
  track: MediaStreamTrack,
  base: MediaTrackConstraints,
  wanted: CameraValues,
): Promise<void> => {
  await track.applyConstraints(base)
  const caps = readCaps(track)
  const supported = Object.entries(wanted).filter(([name]) => name in caps)
  if (supported.length === 0) return
  // TypeScript does not know the image capture constraints.
  const advanced = [Object.fromEntries(supported) as MediaTrackConstraintSet]
  try {
    await track.applyConstraints({ ...base, advanced })
  } catch {
    // Chrome refuses to mix image capture controls with size and frame rate, and keeps the latter.
    await track.applyConstraints({ advanced })
  }
}
