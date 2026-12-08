import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { PlannerPocket } from '@garage/planner'

export type OpenPiece<Msg> = (projectId: string, pieceId: string) => Msg

export const pocketCard =
  <Msg>(h: Html.H<Msg>) =>
  (
    { matchedProjectId, matchedPieceId }: PlannerPocket,
    className: string,
    onOpenPiece: OpenPiece<Msg>,
    ...children: ReadonlyArray<View.Input<Msg>>
  ) =>
    matchedProjectId !== undefined && matchedProjectId !== '' && matchedPieceId !== undefined && matchedPieceId !== ''
      ? h.button
          .class(className, 'pocket-action')
          .attr('type', 'button')
          .on('click', onOpenPiece(matchedProjectId, matchedPieceId))
          .children(...children)
      : h.div.class(className).children(...children)
