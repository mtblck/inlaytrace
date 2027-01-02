/** The tool rail down the canvas's left edge in Image and Edit shapes: each has its own tools, and a swatch of the color in hand under them. */
import { useRef } from 'react'
import { CLEAN_TOOLS, ToolRail } from '../Workspace'
import { FillSwatch } from '../Studio'
import type { Workspace } from '../../state/useWorkspace'

export function ModeRail(w: Workspace) {
  const { chooseCleanTool, editTools, chooseTool, settings, tool, workMode, editView, cleanTool, brush, setBrush, selectedShown, styleSelection, fillColour, setFillColour } = w
  const swatchSeq = useRef(0)
  const swatchFill = selectedShown.length ? (selectedShown.every((s) => s.fill === selectedShown[0].fill) ? selectedShown[0].fill : null) : fillColour
  const rail = (
    <ToolRail
      tools={editTools}
      // With the Hand or Zoom in hand (H, Z), none of these is.
      tool={editView ? null : tool}
      onTool={chooseTool}
      swatch={(slim) => (
        <FillSwatch
          slim={slim}
          color={swatchFill}
          label={selectedShown.length ? 'Selection color' : 'Draw color'}
          name="Fill"
          hint={selectedShown.length ? `The selected ${selectedShown.length === 1 ? 'shape’s' : 'shapes’'} color: click to change it` : 'The color new shapes and fills are drawn in: click to change it'}
          onColor={(hex) => (selectedShown.length ? styleSelection({ fill: hex }, `style-swatch-${swatchSeq.current}`) : setFillColour(hex))}
          onDone={() => swatchSeq.current++}
        />
      )}
    />
  )
  const cleanRail = (
    <ToolRail
      tools={CLEAN_TOOLS(settings.removeBackground)}
      tool={cleanTool}
      onTool={chooseCleanTool}
      swatch={(slim) => <FillSwatch slim={slim} color={brush.color} label="Paint color" name="Color" hint="The color the Brush and Fill paint in: click to change it" onColor={(hex) => setBrush((b) => ({ ...b, color: hex }))} />}
    />
  )
  // Look and Make have no tools of their own: Edit shapes opens the drawing's (H, Z and I still pick the Hand, Zoom and the Eyedropper).
  return workMode === 'edit' ? rail : workMode === 'clean' ? cleanRail : null
}
