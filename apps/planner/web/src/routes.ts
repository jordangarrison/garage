import { Route } from '@effect/ui'
import * as Schema from 'effect/Schema'

export const AppRoute = Route.union({
  Home: Route.make('/'),
  Projects: Route.make('/projects'),
  Project: Route.make('/projects/:id', {
    params: { id: Schema.NonEmptyString },
    search: { piece: Schema.optional(Schema.String) },
  }),
  Money: Route.make('/money'),
  Time: Route.make('/time'),
  Documents: Route.make('/documents', {
    search: { doc: Schema.optional(Schema.String), new: Schema.optional(Schema.String) },
  }),
  NotFound: Route.make('/*'),
})

export type AppRoute = typeof AppRoute.Type
export const projectPath = ({ id, piece }: { readonly id: string; readonly piece?: string }) =>
  AppRoute.print(AppRoute.Project({ params: { id }, search: { piece } }))
export const documentsPath = (doc?: string) => AppRoute.print(AppRoute.Documents({ search: { doc } }))
