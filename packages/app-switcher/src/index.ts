import { Command, UiSchema } from '@effect/ui'
import { Html, HtmlCommand, HtmlSubscription } from '@effect/ui/html'
import * as Arr from 'effect/Array'
import * as Schema from 'effect/Schema'

export const garageApps = [
  { id: 'hub', label: 'Hub', href: '/' },
  { id: 'planner', label: 'Planner', href: '/planner/' },
] as const

export type GarageApp = (typeof garageApps)[number]
export type GarageAppId = GarageApp['id']

const Trigger = Html.ref('GarageSwitcherTrigger', 'button')
const Message = UiSchema.TaggedEnum({
  Toggled: { open: Schema.Boolean },
  Escape: {},
})

// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI host mounts components in the framework's native form.
export const AppSwitcher = Html.component({
  name: 'GarageAppSwitcher',
  props: Schema.Struct({
    active: Schema.Literals(['hub', 'planner', 'settings']),
    panelId: Schema.NonEmptyString,
  }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Message,
}).make({
  init: () => ({ open: false }),
  update: {
    Toggled: ($, { open }) => $.evolve({ open }),
    Escape: ($) => $.evolve({ open: false }).run(HtmlCommand.Focus.make({ ref: Trigger }).pipe(Command.asNoop)),
  },
  subscriptions: ({ model }) => [
    model.open &&
      HtmlSubscription.onDocument(
        'keydown',
        ({ key, defaultPrevented }) => (key === 'Escape' && !defaultPrevented ? Message.Escape() : undefined),
        { preventDefault: true }
      ),
  ],
  view: (h, { open }) => {
    const { active, panelId } = h.props
    return h.div.class('garage-switcher').children(
      h.button
        .ref(Trigger)
        .class('garage-switcher__trigger')
        .attr('type', 'button')
        .attr('aria-label', 'Switch Garage app')
        .attr('aria-expanded', String(open))
        .attr('aria-controls', panelId)
        .attr('popovertarget', panelId)
        .children(
          h.span
            .class('garage-switcher__waffle')
            .attr('aria-hidden', 'true')
            .children(...Arr.makeBy(9, () => h.span()))
        ),
      h.nav
        .id(panelId)
        .class('garage-switcher__panel')
        .attr('aria-label', 'Garage apps')
        .popover('auto', open)
        .on('toggle', ({ open: next }) => Message.Toggled({ open: next }))
        .children(
          ...Arr.map(garageApps, ({ id, label, href }) =>
            h.a
              .class('garage-switcher__link')
              .attr('href', href)
              .attr('target', '_top')
              .attr('aria-current', id === active ? 'true' : undefined)
              .children(label)
          ),
          h.hr.class('garage-switcher__divider'),
          h.a
            .class('garage-switcher__link')
            .attr('href', '/settings')
            .attr('target', '_top')
            .attr('aria-current', active === 'settings' ? 'true' : undefined)
            .children('Settings')
        )
    )
  },
})
