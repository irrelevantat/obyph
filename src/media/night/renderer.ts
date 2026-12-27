import type { Filter } from './settings'

const VERTEX = `#version 300 es
out vec2 uv;
void main() {
  // One triangle that covers the whole canvas.
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv = corner;
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`

const AVERAGE = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D frame;
uniform sampler2D history;
uniform float weight;
out vec4 color;
void main() {
  color = vec4(mix(texture(history, uv).rgb, texture(frame, uv).rgb, weight), 1.0);
}`

const GRADE = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D averaged;
uniform sampler2D frame;
uniform float gain;
uniform float gamma;
uniform float contrast;
uniform bool grayscale;
uniform bool split;
out vec4 color;
void main() {
  // Video rows start at the top, WebGL rows at the bottom.
  vec2 at = vec2(uv.x, 1.0 - uv.y);
  if (split && uv.x < 0.5) {
    color = vec4(texture(frame, at).rgb, 1.0);
    return;
  }
  vec3 c = clamp(texture(averaged, at).rgb * gain, 0.0, 1.0);
  c = pow(c, vec3(1.0 / gamma));
  c = clamp((c - 0.5) * contrast + 0.5, 0.0, 1.0);
  if (grayscale) c = vec3(dot(c, vec3(0.2126, 0.7152, 0.0722)));
  if (split && uv.x < 0.503) c = vec3(1.0);
  color = vec4(c, 1.0);
}`

/** Weight of the newest frame in an exponential moving average over about `frames` frames. */
export const averageWeight = (frames: number): number => 2 / (frames + 1)

interface Target {
  texture: WebGLTexture
  framebuffer: WebGLFramebuffer
}

/** The night filter on the GPU. Works on the main thread and in workers. */
export class NightRenderer {
  private readonly gl: WebGL2RenderingContext
  private readonly average: WebGLProgram
  private readonly grade: WebGLProgram
  private readonly frame: WebGLTexture
  private readonly halfFloat: boolean
  private targets: [Target, Target] | null = null

  /** Throws if WebGL 2 is not available. */
  constructor(private readonly canvas: HTMLCanvasElement | OffscreenCanvas) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
    }) as WebGL2RenderingContext | null
    if (!gl) throw new Error('WebGL 2 is not available')
    this.gl = gl
    // With 8 bits, the average of a dark picture would lose the small differences that matter.
    this.halfFloat = Boolean(
      gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float'),
    )
    this.average = this.program(AVERAGE)
    this.grade = this.program(GRADE)
    this.frame = this.texture()
  }

  render(
    source: TexImageSource,
    width: number,
    height: number,
    filter: Filter,
    split = false,
  ): void {
    const { gl, canvas } = this
    if (gl.isContextLost()) throw new Error('WebGL context lost')
    let weight = averageWeight(filter.average)
    if (!this.targets || canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
      this.releaseTargets()
      this.targets = [this.target(width, height), this.target(width, height)]
      weight = 1
    }
    const [history, next] = this.targets
    gl.viewport(0, 0, width, height)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.frame)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
    gl.activeTexture(gl.TEXTURE1)

    gl.useProgram(this.average)
    gl.bindTexture(gl.TEXTURE_2D, history.texture)
    gl.bindFramebuffer(gl.FRAMEBUFFER, next.framebuffer)
    gl.uniform1i(this.uniform(this.average, 'frame'), 0)
    gl.uniform1i(this.uniform(this.average, 'history'), 1)
    gl.uniform1f(this.uniform(this.average, 'weight'), weight)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    gl.useProgram(this.grade)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.bindTexture(gl.TEXTURE_2D, next.texture)
    gl.uniform1i(this.uniform(this.grade, 'frame'), 0)
    gl.uniform1i(this.uniform(this.grade, 'averaged'), 1)
    gl.uniform1f(this.uniform(this.grade, 'gain'), filter.gain)
    gl.uniform1f(this.uniform(this.grade, 'gamma'), filter.gamma)
    gl.uniform1f(this.uniform(this.grade, 'contrast'), filter.contrast)
    gl.uniform1i(this.uniform(this.grade, 'grayscale'), Number(filter.grayscale))
    gl.uniform1i(this.uniform(this.grade, 'split'), Number(split))
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    this.targets = [next, history]
  }

  /** Browsers allow only a few contexts at a time, so this must not wait for garbage collection. */
  dispose(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }

  private uniform(program: WebGLProgram, name: string): WebGLUniformLocation | null {
    return this.gl.getUniformLocation(program, name)
  }

  private program(fragment: string): WebGLProgram {
    const { gl } = this
    const program = gl.createProgram()
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)
      if (!shader) throw new Error('WebGL context lost')
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`Shader: ${gl.getProgramInfoLog(program)}`)
    }
    return program
  }

  private texture(): WebGLTexture {
    const { gl } = this
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return texture
  }

  private target(width: number, height: number): Target {
    const { gl } = this
    const texture = this.texture()
    if (this.halfFloat) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null)
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    }
    const framebuffer = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    return { texture, framebuffer }
  }

  private releaseTargets(): void {
    for (const { texture, framebuffer } of this.targets ?? []) {
      this.gl.deleteTexture(texture)
      this.gl.deleteFramebuffer(framebuffer)
    }
  }
}
