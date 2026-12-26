import { Filter, GlProgram, GpuProgram } from "pixi.js";
import { vertexGlsl, vertexWgsl } from "./filterVertices";
import {
	LUMA_WEIGHTS,
	MAX_KUWAHARA_TAPS,
	PALETTE_DESATURATION,
	SEPIA_MATRIX,
	SKIN_HUE_CENTRE,
	SKIN_HUE_RAMP,
	SKIN_SATURATION_RAMP,
	SKIN_VALUE_RAMP,
	type ToonSettings,
	paletteLumaCap,
	paletteTint,
	resolveToonPlan,
	toonUniformValues,
} from "./toonShading";

// Both programs read their numbers from toonShading, so a tweak cannot land in one
// backend and miss the other. Only the spelling of the two languages differs below.
const f = (value: number) => value.toFixed(5);
const LUMA = `${f(LUMA_WEIGHTS[0])}, ${f(LUMA_WEIGHTS[1])}, ${f(LUMA_WEIGHTS[2])}`;
const HUE_CENTRE = f(SKIN_HUE_CENTRE);
const HUE_0 = f(SKIN_HUE_RAMP[0]);
const HUE_1 = f(SKIN_HUE_RAMP[1]);
// The palette's look never varies with the settings, so it is built in rather than sent.
const TINT = paletteTint().map(f).join(", ");
const TINT_CAP = f(paletteLumaCap());
const DESATURATION = f(PALETTE_DESATURATION);
const SEPIA_R = SEPIA_MATRIX[0].map(f).join(", ");
const SEPIA_G = SEPIA_MATRIX[1].map(f).join(", ");
const SEPIA_B = SEPIA_MATRIX[2].map(f).join(", ");
const SAT_0 = f(SKIN_SATURATION_RAMP[0]);
const SAT_1 = f(SKIN_SATURATION_RAMP[1]);
const VALUE_0 = f(SKIN_VALUE_RAMP[0]);
const VALUE_1 = f(SKIN_VALUE_RAMP[1]);

export const toonFragmentGlsl = `precision highp float;
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform vec4 uInputSize;
uniform vec4 uInputClamp;
uniform vec4 uGrade;
uniform vec4 uOutline;
uniform vec2 uFlatten;
uniform float uPosterise;
uniform float uPalette;

const vec3 kLuma = vec3(${LUMA});

struct Region {
    vec3 color;
    float variance;
};

vec3 saturateColor(vec3 c, float amount)
{
    return clamp(mix(vec3(dot(c, kLuma)), c, amount), 0.0, 1.0);
}

vec3 sepiaColor(vec3 c, float amount)
{
    vec3 full = vec3(
        dot(c, vec3(${SEPIA_R})),
        dot(c, vec3(${SEPIA_G})),
        dot(c, vec3(${SEPIA_B})));
    return clamp(mix(c, full, amount), 0.0, 1.0);
}

vec3 gradeColor(vec3 c)
{
    // The CSS list is brightness, contrast, saturate, then the tint; each filter
    // primitive clamps its own result, so this has to clamp as it goes too.
    c = clamp(c * uGrade.x, 0.0, 1.0);
    c = clamp((c - 0.5) * uGrade.y + 0.5, 0.0, 1.0);
    c = saturateColor(c, uGrade.z);
    float tint = abs(uGrade.w);
    if (tint > 0.0) {
        // Warm is a sepia blend; cool is that blend inverted around white.
        bool warm = uGrade.w > 0.0;
        vec3 flipped = warm ? c : 1.0 - c;
        flipped = sepiaColor(flipped, tint);
        c = warm ? flipped : 1.0 - flipped;
        c = saturateColor(c, 1.0 + tint);
    }
    return c;
}

vec4 sampleGraded(vec2 uv)
{
    vec4 texel = texture(uTexture, clamp(uv, uInputClamp.xy, uInputClamp.zw));
    // Filter inputs are premultiplied; the grade has to see the straight colour.
    vec3 straight = texel.a > 0.0 ? texel.rgb / texel.a : texel.rgb;
    return vec4(gradeColor(straight), texel.a);
}

Region regionStats(vec2 uv, vec2 dir)
{
    int taps = int(uFlatten.x);
    vec2 stepUv = dir * uFlatten.y * uInputSize.zw;
    vec3 sum = vec3(0.0);
    float lumaSum = 0.0;
    float lumaSqSum = 0.0;
    float weight = 0.0;

    for (int y = 0; y <= ${MAX_KUWAHARA_TAPS}; y++) {
        if (y > taps) {
            break;
        }
        for (int x = 0; x <= ${MAX_KUWAHARA_TAPS}; x++) {
            if (x > taps) {
                break;
            }
            vec4 s = sampleGraded(uv + vec2(float(x), float(y)) * stepUv);
            float l = dot(s.rgb, kLuma);
            // Weighting by alpha keeps transparent taps from dragging the mean to black.
            sum += s.rgb * s.a;
            lumaSum += l * s.a;
            lumaSqSum += l * l * s.a;
            weight += s.a;
        }
    }

    float invWeight = 1.0 / max(weight, 0.0001);
    float mean = lumaSum * invWeight;
    return Region(sum * invWeight, max(lumaSqSum * invWeight - mean * mean, 0.0));
}

float outlineEdge(vec2 uv)
{
    vec2 d = uOutline.x * uInputSize.zw;
    float tl = dot(sampleGraded(uv + vec2(-d.x, -d.y)).rgb, kLuma);
    float tc = dot(sampleGraded(uv + vec2(0.0, -d.y)).rgb, kLuma);
    float tr = dot(sampleGraded(uv + vec2(d.x, -d.y)).rgb, kLuma);
    float ml = dot(sampleGraded(uv + vec2(-d.x, 0.0)).rgb, kLuma);
    float mr = dot(sampleGraded(uv + vec2(d.x, 0.0)).rgb, kLuma);
    float bl = dot(sampleGraded(uv + vec2(-d.x, d.y)).rgb, kLuma);
    float bc = dot(sampleGraded(uv + vec2(0.0, d.y)).rgb, kLuma);
    float br = dot(sampleGraded(uv + vec2(d.x, d.y)).rgb, kLuma);
    float gx = (tl + 2.0 * ml + bl) - (tr + 2.0 * mr + br);
    float gy = (tl + 2.0 * tc + tr) - (bl + 2.0 * bc + br);
    // A quarter of the kernel weight brings a hard black/white edge back to about 1.
    float magnitude = length(vec2(gx, gy)) * 0.25;
    return smoothstep(uOutline.z - uOutline.w, uOutline.z + uOutline.w, magnitude);
}

float hueOf(vec3 c)
{
    float mx = max(c.r, max(c.g, c.b));
    float mn = min(c.r, min(c.g, c.b));
    float d = mx - mn;
    if (d <= 0.00001) {
        return 0.0;
    }
    float h;
    if (mx == c.r) {
        h = (c.g - c.b) / d;
    } else if (mx == c.g) {
        h = 2.0 + (c.b - c.r) / d;
    } else {
        h = 4.0 + (c.r - c.g) / d;
    }
    h = h / 6.0;
    return h - floor(h);
}

float skinWeight(vec3 c)
{
    float mx = max(c.r, max(c.g, c.b));
    float mn = min(c.r, min(c.g, c.b));
    float saturation = (mx - mn) / max(mx, 0.0001);
    // The short way round the circle, so hues just below red count as much as those above.
    float hueDistance = abs(fract(hueOf(c) - ${HUE_CENTRE} + 0.5) - 0.5);
    return (1.0 - smoothstep(${HUE_0}, ${HUE_1}, hueDistance))
        * smoothstep(${SAT_0}, ${SAT_1}, saturation)
        * smoothstep(${VALUE_0}, ${VALUE_1}, mx);
}

void main(void)
{
    vec2 uv = vTextureCoord;
    vec4 base = sampleGraded(uv);
    vec3 color = base.rgb;

    if (uFlatten.x >= 1.0) {
        Region best = regionStats(uv, vec2(-1.0, -1.0));
        Region other = regionStats(uv, vec2(1.0, -1.0));
        if (other.variance < best.variance) {
            best = other;
        }
        other = regionStats(uv, vec2(-1.0, 1.0));
        if (other.variance < best.variance) {
            best = other;
        }
        other = regionStats(uv, vec2(1.0, 1.0));
        if (other.variance < best.variance) {
            best = other;
        }
        // The centre alpha is kept so flattening cannot eat into the mask edge.
        color = best.color;
    }

    if (uPosterise >= 2.0) {
        float bands = uPosterise - 1.0;
        float l = dot(color, kLuma);
        float stepped = floor(l * bands + 0.5) / bands;
        // Scaling rather than replacing leaves hue and saturation where they were.
        color = clamp(color * (stepped / max(l, 0.001)), 0.0, 1.0);
    }

    if (uPalette > 0.0) {
        // Capping the level rather than clipping the colour keeps a bright face yellow.
        float level = min(dot(color, kLuma), ${TINT_CAP});
        vec3 tinted = vec3(${TINT}) * level;
        tinted = mix(tinted, vec3(level), ${DESATURATION});
        color = mix(color, tinted, skinWeight(color) * uPalette);
    }

    // Last, so the palette cannot lift the lines back out of black.
    if (uOutline.y > 0.0) {
        color *= 1.0 - uOutline.y * outlineEdge(uv);
    }

    finalColor = vec4(color * base.a, base.a);
}`;

export const toonFragmentWgsl = `struct GlobalFilterUniforms {
  uInputSize:vec4<f32>,
  uInputPixel:vec4<f32>,
  uInputClamp:vec4<f32>,
  uOutputFrame:vec4<f32>,
  uGlobalFrame:vec4<f32>,
  uOutputTexture:vec4<f32>,
};

struct ToonUniforms {
  uGrade:vec4<f32>,
  uOutline:vec4<f32>,
  uFlatten:vec2<f32>,
  uPosterise:f32,
  uPalette:f32,
};

struct Region {
  color:vec3<f32>,
  variance:f32,
};

@group(0) @binding(0) var<uniform> gfu: GlobalFilterUniforms;
@group(0) @binding(1) var uTexture: texture_2d<f32>;
@group(0) @binding(2) var uSampler: sampler;
@group(1) @binding(0) var<uniform> toonUniforms : ToonUniforms;

const kLuma = vec3<f32>(${LUMA});

fn saturateColor(c:vec3<f32>, amount:f32) -> vec3<f32>
{
    return clamp(mix(vec3<f32>(dot(c, kLuma)), c, amount), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn sepiaColor(c:vec3<f32>, amount:f32) -> vec3<f32>
{
    let full = vec3<f32>(
        dot(c, vec3<f32>(${SEPIA_R})),
        dot(c, vec3<f32>(${SEPIA_G})),
        dot(c, vec3<f32>(${SEPIA_B})));
    return clamp(mix(c, full, amount), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn gradeColor(raw:vec3<f32>) -> vec3<f32>
{
    // The CSS list is brightness, contrast, saturate, then the tint; each filter
    // primitive clamps its own result, so this has to clamp as it goes too.
    var c = clamp(raw * toonUniforms.uGrade.x, vec3<f32>(0.0), vec3<f32>(1.0));
    c = clamp((c - vec3<f32>(0.5)) * toonUniforms.uGrade.y + vec3<f32>(0.5), vec3<f32>(0.0), vec3<f32>(1.0));
    c = saturateColor(c, toonUniforms.uGrade.z);
    let tint = abs(toonUniforms.uGrade.w);
    if (tint > 0.0) {
        // Warm is a sepia blend; cool is that blend inverted around white.
        let warm = toonUniforms.uGrade.w > 0.0;
        var flipped = select(vec3<f32>(1.0) - c, c, warm);
        flipped = sepiaColor(flipped, tint);
        c = select(vec3<f32>(1.0) - flipped, flipped, warm);
        c = saturateColor(c, 1.0 + tint);
    }
    return c;
}

fn sampleGraded(uv:vec2<f32>) -> vec4<f32>
{
    let texel = textureSampleLevel(uTexture, uSampler, clamp(uv, gfu.uInputClamp.xy, gfu.uInputClamp.zw), 0.0);
    // Filter inputs are premultiplied; the grade has to see the straight colour.
    var straight = texel.rgb;
    if (texel.a > 0.0) {
        straight = texel.rgb / texel.a;
    }
    return vec4<f32>(gradeColor(straight), texel.a);
}

fn regionStats(uv:vec2<f32>, dir:vec2<f32>) -> Region
{
    let taps = i32(toonUniforms.uFlatten.x);
    let stepUv = dir * toonUniforms.uFlatten.y * gfu.uInputSize.zw;
    var sum = vec3<f32>(0.0);
    var lumaSum:f32 = 0.0;
    var lumaSqSum:f32 = 0.0;
    var weight:f32 = 0.0;

    for (var y:i32 = 0; y <= ${MAX_KUWAHARA_TAPS}; y = y + 1) {
        if (y > taps) {
            break;
        }
        for (var x:i32 = 0; x <= ${MAX_KUWAHARA_TAPS}; x = x + 1) {
            if (x > taps) {
                break;
            }
            let s = sampleGraded(uv + vec2<f32>(f32(x), f32(y)) * stepUv);
            let l = dot(s.rgb, kLuma);
            // Weighting by alpha keeps transparent taps from dragging the mean to black.
            sum = sum + s.rgb * s.a;
            lumaSum = lumaSum + l * s.a;
            lumaSqSum = lumaSqSum + l * l * s.a;
            weight = weight + s.a;
        }
    }

    let invWeight = 1.0 / max(weight, 0.0001);
    let mean = lumaSum * invWeight;
    return Region(sum * invWeight, max(lumaSqSum * invWeight - mean * mean, 0.0));
}

fn outlineEdge(uv:vec2<f32>) -> f32
{
    let d = toonUniforms.uOutline.x * gfu.uInputSize.zw;
    let tl = dot(sampleGraded(uv + vec2<f32>(-d.x, -d.y)).rgb, kLuma);
    let tc = dot(sampleGraded(uv + vec2<f32>(0.0, -d.y)).rgb, kLuma);
    let tr = dot(sampleGraded(uv + vec2<f32>(d.x, -d.y)).rgb, kLuma);
    let ml = dot(sampleGraded(uv + vec2<f32>(-d.x, 0.0)).rgb, kLuma);
    let mr = dot(sampleGraded(uv + vec2<f32>(d.x, 0.0)).rgb, kLuma);
    let bl = dot(sampleGraded(uv + vec2<f32>(-d.x, d.y)).rgb, kLuma);
    let bc = dot(sampleGraded(uv + vec2<f32>(0.0, d.y)).rgb, kLuma);
    let br = dot(sampleGraded(uv + vec2<f32>(d.x, d.y)).rgb, kLuma);
    let gx = (tl + 2.0 * ml + bl) - (tr + 2.0 * mr + br);
    let gy = (tl + 2.0 * tc + tr) - (bl + 2.0 * bc + br);
    // A quarter of the kernel weight brings a hard black/white edge back to about 1.
    let magnitude = length(vec2<f32>(gx, gy)) * 0.25;
    return smoothstep(toonUniforms.uOutline.z - toonUniforms.uOutline.w, toonUniforms.uOutline.z + toonUniforms.uOutline.w, magnitude);
}

fn hueOf(c:vec3<f32>) -> f32
{
    let mx = max(c.r, max(c.g, c.b));
    let mn = min(c.r, min(c.g, c.b));
    let d = mx - mn;
    if (d <= 0.00001) {
        return 0.0;
    }
    var h:f32;
    if (mx == c.r) {
        h = (c.g - c.b) / d;
    } else if (mx == c.g) {
        h = 2.0 + (c.b - c.r) / d;
    } else {
        h = 4.0 + (c.r - c.g) / d;
    }
    h = h / 6.0;
    return h - floor(h);
}

fn skinWeight(c:vec3<f32>) -> f32
{
    let mx = max(c.r, max(c.g, c.b));
    let mn = min(c.r, min(c.g, c.b));
    let saturation = (mx - mn) / max(mx, 0.0001);
    // The short way round the circle, so hues just below red count as much as those above.
    let hueDistance = abs(fract(hueOf(c) - ${HUE_CENTRE} + 0.5) - 0.5);
    return (1.0 - smoothstep(${HUE_0}, ${HUE_1}, hueDistance))
        * smoothstep(${SAT_0}, ${SAT_1}, saturation)
        * smoothstep(${VALUE_0}, ${VALUE_1}, mx);
}

@fragment
fn mainFragment(
    @builtin(position) position: vec4<f32>,
    @location(0) uv : vec2<f32>
) -> @location(0) vec4<f32> {
    let base = sampleGraded(uv);
    var color = base.rgb;

    if (toonUniforms.uFlatten.x >= 1.0) {
        var best = regionStats(uv, vec2<f32>(-1.0, -1.0));
        var other = regionStats(uv, vec2<f32>(1.0, -1.0));
        if (other.variance < best.variance) {
            best = other;
        }
        other = regionStats(uv, vec2<f32>(-1.0, 1.0));
        if (other.variance < best.variance) {
            best = other;
        }
        other = regionStats(uv, vec2<f32>(1.0, 1.0));
        if (other.variance < best.variance) {
            best = other;
        }
        // The centre alpha is kept so flattening cannot eat into the mask edge.
        color = best.color;
    }

    if (toonUniforms.uPosterise >= 2.0) {
        let bands = toonUniforms.uPosterise - 1.0;
        let l = dot(color, kLuma);
        let stepped = floor(l * bands + 0.5) / bands;
        // Scaling rather than replacing leaves hue and saturation where they were.
        color = clamp(color * (stepped / max(l, 0.001)), vec3<f32>(0.0), vec3<f32>(1.0));
    }

    if (toonUniforms.uPalette > 0.0) {
        // Capping the level rather than clipping the colour keeps a bright face yellow.
        let level = min(dot(color, kLuma), ${TINT_CAP});
        var tinted = vec3<f32>(${TINT}) * level;
        tinted = mix(tinted, vec3<f32>(level), ${DESATURATION});
        color = mix(color, tinted, skinWeight(color) * toonUniforms.uPalette);
    }

    // Last, so the palette cannot lift the lines back out of black.
    if (toonUniforms.uOutline.y > 0.0) {
        color = color * (1.0 - toonUniforms.uOutline.y * outlineEdge(uv));
    }

    return vec4<f32>(color * base.a, base.a);
}`;

export class ToonFilter extends Filter {
	private declare uniforms: {
		uGrade: Float32Array;
		uOutline: Float32Array;
		uFlatten: Float32Array;
		uPosterise: number;
		uPalette: number;
	};

	constructor(settings: ToonSettings = {}) {
		super({
			resolution: "inherit",
			glProgram: GlProgram.from({
				vertex: vertexGlsl,
				fragment: toonFragmentGlsl,
				name: "toon-filter",
			}),
			gpuProgram: GpuProgram.from({
				vertex: { source: vertexWgsl, entryPoint: "mainVertex" },
				fragment: { source: toonFragmentWgsl, entryPoint: "mainFragment" },
			}),
			resources: {
				toonUniforms: {
					uGrade: { value: new Float32Array([1, 1, 1, 0]), type: "vec4<f32>" },
					uOutline: { value: new Float32Array(4), type: "vec4<f32>" },
					uFlatten: { value: new Float32Array(2), type: "vec2<f32>" },
					uPosterise: { value: 0, type: "f32" },
					uPalette: { value: 0, type: "f32" },
				},
			},
		});
		this.uniforms = this.resources.toonUniforms.uniforms;
		this.padding = 0;
		this.setToon(settings);
	}

	/** Sets every stage at once; neutral settings switch the whole pass off. */
	setToon(settings: ToonSettings = {}) {
		const plan = resolveToonPlan(settings);
		const values = toonUniformValues(plan);
		this.uniforms.uGrade.set(values.grade);
		this.uniforms.uOutline.set(values.outline);
		this.uniforms.uFlatten.set(values.flatten);
		this.uniforms.uPosterise = values.posterise;
		this.uniforms.uPalette = values.palette;
		this.enabled = !plan.neutral;
	}
}
