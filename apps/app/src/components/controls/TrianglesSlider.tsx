import { Slider } from './fields'
import { TRIANGLES } from '../../engine/presets'

/** Low-poly's one slider of its own, in Adjust and in the Look step's Fine-tune. */
export const TrianglesSlider = ({ value, onChange }: { value: number; onChange: (v: number) => void }) => (
  <Slider label="Triangles" value={value} min={TRIANGLES.min} max={TRIANGLES.max} step={100} onChange={onChange} format={(v) => `about ${v.toLocaleString('en-US')}`} hint="More triangles follow the picture more closely; fewer look bolder and make a smaller file." />
)
