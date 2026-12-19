import { useTranslation } from 'react-i18next'
import { useEffect } from 'react'
import { Background, ConnectionMode, Controls, ReactFlow, useNodesState, type Edge, type XYPosition } from '@xyflow/react'
import { GraphNode, type RelationNode } from './GraphNode'

const nodeTypes = { relation: GraphNode }
// The same margin as the former padding of 0.22, which React Flow 13 would read as pixels.
const fitViewOptions = { padding: '9%', maxZoom: 1 } as const

/** Keep the high-frequency drag updates inside the canvas, preserving React Flow's dragging state. */
export function GraphCanvas({ nodes: initialNodes, edges, onMove, onClearSelection }: {
  nodes: RelationNode[]
  edges: Edge[]
  onMove: (id: string, position: XYPosition) => void
  onClearSelection: () => void
}) {
  const { t } = useTranslation()
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes)
  // Changes from navigation, display mode, or relation data update labels and saved positions.
  // Pointer movement only uses onNodesChange and does not rebuild the parent graph.
  useEffect(() => setNodes(initialNodes), [initialNodes, setNodes])

  return (
    <ReactFlow
      ariaLabelConfig={{
        'controls.ariaLabel': t('ui:controlPanel'),
        'controls.zoomIn.ariaLabel': t('ui:zoomIn'),
        'controls.zoomOut.ariaLabel': t('ui:zoomOut'),
        'controls.fitView.ariaLabel': t('ui:fitView'),
      }}
      // React Flow 13 would otherwise take its colours from a dark system theme while the app is light. Its light
      // defaults stay, as before; nodes, edges and controls carry the app theme.
      forceColorMode="light"
      nodes={nodes}
      edges={edges}
      onNodesChange={onNodesChange}
      onNodeDragStop={(_, node) => onMove(node.id, node.position)}
      nodeTypes={nodeTypes}
      connectionMode={ConnectionMode.Loose}
      fitView
      fitViewOptions={fitViewOptions}
      nodesDraggable
      zoomOnDoubleClick={false}
      nodeDragThreshold={4}
      nodesConnectable={false}
      nodesFocusable={false}
      edgesFocusable={false}
      minZoom={0.25}
      maxZoom={1.6}
      onPaneClick={onClearSelection}
    >
      <Background color="var(--border)" gap={24} size={1} />
      <Controls showInteractive={false} fitViewOptions={fitViewOptions} />
    </ReactFlow>
  )
}
