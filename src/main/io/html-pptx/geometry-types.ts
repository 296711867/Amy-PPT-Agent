export interface RectPx {
  x: number
  y: number
  w: number
  h: number
}

export interface RadiusPx {
  rx: number
  ry: number
}

export interface CornerRadiiPx {
  tl: RadiusPx
  tr: RadiusPx
  br: RadiusPx
  bl: RadiusPx
}

export interface BorderWidthsPx {
  top: number
  right: number
  bottom: number
  left: number
}

export interface PptxGeometryEmu {
  x: number
  y: number
  cx: number
  cy: number
}

export interface RoundedClipBox {
  rect: RectPx
  radii: CornerRadiiPx
}

export type GeometryPlan =
  | { kind: 'rect' }
  | { kind: 'ellipse' }
  | { kind: 'roundRect'; adj: number }
  | {
      kind: 'round2SameRect'
      adj1: number
      adj2: number
    }
  | {
      kind: 'custom'
      radii: CornerRadiiPx
    }

export interface GeometrySpec {
  sourceId: string
  target: 'picture' | 'shape'
  bounds: PptxGeometryEmu
  sourceRect: RectPx
  order?: number
  plan: GeometryPlan
  fillHex?: string
}

export interface SlideGeometrySidecar {
  pageId: string
  geometries: GeometrySpec[]
}

export interface GeometryNormalizationReason {
  pageId: string
  sourceId: string
  reason: string
}

export interface GeometryNormalizationSummary {
  slidesUpdated: number
  picturesUpdated: number
  shapesUpdated: number
  unchanged: number
  skipped: number
  reasons: GeometryNormalizationReason[]
}
