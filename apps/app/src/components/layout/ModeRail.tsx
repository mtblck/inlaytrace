/** The tool rail down the canvas's left edge: each mode has its own tools, and a swatch of the color in hand under them. */
import { useRef } from 'react'
import { CLEAN_TOOLS, EDIT_TOOLS, ToolRail, VIEW_TOOLS } from '../Workspace'
import { FillSwatch } from '../Studio'
import type { Workspace } from '../../state/useWorkspace'

export function ModeRail(w: Workspace) {
  const { chooseCleanTool, lineCount, lineTrace, chooseTool, chooseViewTool, settings, tool, workMode, viewTool, cleanTool, brush, setBrush, selectedShown, styleSelection, fillColour, setFillColour } = w
  const swatchSeq = useRef(0)
  const swatchFill = selectedShown.length ? (selectedShown.every((s) => s.fill === selectedShown[0].fill) ? selectedShown[0].fill : null) : fillColour
  const rail = (
    <ToolRail
      tools={EDIT_TOOLS(lineCount, lineTrace)}
      tool={tool}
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
  const viewRail = (
    <ToolRail
      tools={VIEW_TOOLS}
      tool={viewTool}
      onTool={chooseViewTool}
      swatch={(slim) => (
        <FillSwatch
          slim={slim}
          color={fillColour}
          label="Draw color"
          name="Fill"
          hint="The color in hand, which new shapes and fills are drawn in: click to change it, or pick one from the image with the Eyedropper"
          onColor={setFillColour}
        />
      )}
    />
  )
  return workMode === 'edit' ? rail : workMode === 'clean' ? cleanRail : viewRail
}
