import { Command, Head, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { CalendarMember, CalendarSourceSummary, UpdateSource } from '@garage/calendar'
import {
  CacheSuiteTheme,
  customColorDefaults,
  EffectiveTheme,
  HexColor,
  paletteLabels,
  SuiteThemeSettings,
  ThemePreference,
  ThemePreset,
  themeLabels,
} from '@garage/theme'
import * as Arr from 'effect/Array'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import {
  DeleteMemberCommand,
  DisconnectSourceCommand,
  GetBootstrap,
  ListSources,
  SaveMemberCommand,
  TriggerSyncCommand,
  UpdateHubSettingsCommand,
  UpdateSourceCommand,
} from '../api.js'
import { renderAppShell } from '../components/AppShell.js'
import { HubSettings, MemberColorToken } from '../rpc.js'
import {
  buildMemberWrite,
  calendarSourceStatus,
  memberColorLabels,
  memberDraft,
  MemberDraft,
} from '../settings-helpers.js'
import { ThemeEvents } from '../theme.js'
import { accentForToken, syncSummary } from '../view-helpers.js'

const DisplayForm = HubSettings.mapFields((fields) => ({ ...fields, hubTitle: Schema.String }))
const DisplayDraft = DisplayForm.mapFields((fields) => ({
  hubTitle: Schema.optionalKey(fields.hubTitle),
  clockFormat: Schema.optionalKey(fields.clockFormat),
  defaultEink: Schema.optionalKey(fields.defaultEink),
  showPinnedNote: Schema.optionalKey(fields.showPinnedNote),
  showRemindersOnBoard: Schema.optionalKey(fields.showRemindersOnBoard),
}))
const AppearanceDraft = Schema.Struct({
  themePreset: Schema.optionalKey(ThemePreset),
  customBgHex: Schema.optionalKey(HexColor),
  customAccentHex: Schema.optionalKey(HexColor),
})
const timezoneChoices = [
  { timezone: 'local', label: 'Browser local time' },
  { timezone: 'America/Chicago', label: 'Central (America/Chicago)' },
  { timezone: 'America/New_York', label: 'Eastern (America/New_York)' },
  { timezone: 'America/Denver', label: 'Mountain (America/Denver)' },
  { timezone: 'America/Los_Angeles', label: 'Pacific (America/Los_Angeles)' },
  { timezone: 'UTC', label: 'UTC' },
]
const Feedback = Schema.Struct({ message: Schema.String, failed: Schema.Boolean })
const SourceNameDrafts = Schema.Record(Schema.String, Schema.String)

const withoutSourceNameDraft = (drafts: typeof SourceNameDrafts.Type, id: string) => {
  const { [id]: _removed, ...rest } = drafts
  return rest
}

const Message = UiSchema.TaggedEnum({
  AppearanceChanged: { preference: ThemePreference },
  EditMember: { member: CalendarMember },
  ResetMemberForm: {},
  ChangedMemberName: { displayName: Schema.String },
  ChangedMemberColor: { colorToken: MemberColorToken },
  SaveMember: {},
  SavedMember: {},
  ConfirmDelete: { id: Schema.String },
  CancelDelete: {},
  DeleteMember: { id: Schema.String },
  DeletedMember: { id: Schema.String },
  MemberWriteFailed: { message: Schema.String },
  ChangedDisplay: { fields: DisplayDraft },
  SaveDisplay: { settings: DisplayForm },
  SavedDisplay: {},
  DisplayWriteFailed: { message: Schema.String },
  ChangedSharedTheme: { fields: AppearanceDraft },
  SaveSharedTheme: { settings: HubSettings },
  SharedThemeSaved: { settings: SuiteThemeSettings },
  ChangedTimezone: { timezone: Schema.String },
  SaveTimezone: { settings: HubSettings },
  TimezoneSaved: {},
  TimezoneFailed: { message: Schema.String },
  SharedThemeFailed: { message: Schema.String },
  SyncSources: {},
  FinishedSync: { feedback: Feedback },
  UpdateSource: { source: UpdateSource },
  ChangedSourceName: { id: Schema.String, name: Schema.String },
  RenameSource: { source: CalendarSourceSummary, name: Schema.String },
  ConfirmDisconnect: { id: Schema.String },
  CancelDisconnect: {},
  DisconnectSource: { id: Schema.String },
  FinishedSourceWrite: { feedback: Feedback, clearNameDraftId: Schema.NullOr(Schema.String) },
})

const card = 'paper-card flex flex-col gap-4 p-4 sm:p-6'
const field = 'touch-target w-full rounded-lg border border-rule-strong bg-paper px-3 py-2 disabled:opacity-60'
const button =
  'touch-target rounded-lg border border-rule-strong bg-paper px-3 font-medium hover:bg-surface disabled:opacity-60'
const primary =
  'touch-target rounded-lg bg-action px-4 font-semibold text-on-action hover:bg-action-hover disabled:opacity-60'

// @effect-diagnostics-next-line missingPipeableSignature:off -- The UI parent mounts this component using the framework's call signature.
export const SettingsPage = Html.component({
  name: 'SettingsPage',
  props: Schema.Struct({
    preference: ThemePreference,
    effectiveTheme: EffectiveTheme,
    googleConnected: Schema.Boolean,
  }),
  model: Schema.Struct({
    member: MemberDraft,
    deleteId: Schema.Option(Schema.String),
    display: DisplayDraft,
    appearance: AppearanceDraft,
    timezone: Schema.Option(Schema.String),
    timezoneFeedback: Schema.Option(Feedback),
    appearanceFeedback: Schema.Option(Feedback),
    memberFeedback: Schema.Option(Feedback),
    displayFeedback: Schema.Option(Feedback),
    syncFeedback: Schema.Option(Feedback),
    disconnectId: Schema.Option(Schema.String),
    sourceFeedback: Schema.Option(Feedback),
    sourceNameDrafts: SourceNameDrafts,
  }),
  message: Message,
  events: ThemeEvents,
  queries: {
    bootstrap: { query: GetBootstrap, args: () => ({}) },
    sources: { query: ListSources, args: () => ({}) },
  },
}).make({
  init: () => ({
    member: memberDraft(),
    deleteId: Option.none(),
    display: {},
    appearance: {},
    timezone: Option.none(),
    timezoneFeedback: Option.none(),
    appearanceFeedback: Option.none(),
    memberFeedback: Option.none(),
    displayFeedback: Option.none(),
    syncFeedback: Option.none(),
    disconnectId: Option.none(),
    sourceFeedback: Option.none(),
    sourceNameDrafts: {},
  }),
  update: ($, message) =>
    Message.match(message, {
      AppearanceChanged: ({ preference }) => $.emit(ThemeEvents.PreferenceChanged({ preference })),
      EditMember: ({ member }) =>
        $.evolve({ member: memberDraft(member), deleteId: Option.none(), memberFeedback: Option.none() }),
      ResetMemberForm: () => $.evolve({ member: memberDraft(), memberFeedback: Option.none() }),
      ChangedMemberName: ({ displayName }) =>
        $.evolve({ member: { ...$.model.member, displayName }, memberFeedback: Option.none() }),
      ChangedMemberColor: ({ colorToken }) =>
        $.evolve({ member: { ...$.model.member, colorToken }, memberFeedback: Option.none() }),
      SaveMember: () =>
        Option.match(buildMemberWrite($.model.member), {
          onNone: () => $.evolve({ memberFeedback: Option.some({ failed: true, message: 'Enter a name.' }) }),
          onSome: (write) =>
            $.evolve({ memberFeedback: Option.none() }).run(
              SaveMemberCommand.make(write).pipe(
                Command.match({
                  onSuccess: () => Message.SavedMember(),
                  onFailure: (error) => Message.MemberWriteFailed({ message: error.message }),
                }),
                Command.afterRefetch('5 seconds')
              )
            ),
        }),
      SavedMember: () =>
        $.evolve({ member: memberDraft(), memberFeedback: Option.some({ failed: false, message: 'Member saved.' }) }),
      ConfirmDelete: ({ id }) => $.evolve({ deleteId: Option.some(id), memberFeedback: Option.none() }),
      CancelDelete: () => $.evolve({ deleteId: Option.none() }),
      DeleteMember: ({ id }) =>
        $.run(
          DeleteMemberCommand.make({ id }).pipe(
            Command.match({
              onSuccess: () => Message.DeletedMember({ id }),
              onFailure: (error) => Message.MemberWriteFailed({ message: error.message }),
            }),
            Command.afterRefetch('5 seconds')
          )
        ),
      DeletedMember: ({ id }) =>
        $.evolve({
          member: $.model.member.id === id ? memberDraft() : $.model.member,
          deleteId: Option.none(),
          memberFeedback: Option.some({ failed: false, message: 'Member deleted.' }),
        }),
      MemberWriteFailed: ({ message }) => $.evolve({ memberFeedback: Option.some({ failed: true, message }) }),
      ChangedDisplay: ({ fields }) =>
        $.evolve({ display: { ...$.model.display, ...fields }, displayFeedback: Option.none() }),
      SaveDisplay: ({ settings }) => {
        const hubTitle = Str.trim(settings.hubTitle)
        if (!Str.isNonEmpty(hubTitle)) {
          return $.evolve({ displayFeedback: Option.some({ failed: true, message: 'Enter a Hub display title.' }) })
        }
        return $.evolve({ displayFeedback: Option.none() }).run(
          UpdateHubSettingsCommand.make({ ...settings, hubTitle }).pipe(
            Command.match({
              onSuccess: () => Message.SavedDisplay(),
              onFailure: (error) => Message.DisplayWriteFailed({ message: error.message }),
            }),
            Command.afterRefetch('5 seconds')
          )
        )
      },
      SavedDisplay: () =>
        $.evolve({ display: {}, displayFeedback: Option.some({ failed: false, message: 'Display settings saved.' }) }),
      DisplayWriteFailed: ({ message }) => $.evolve({ displayFeedback: Option.some({ failed: true, message }) }),
      ChangedSharedTheme: ({ fields }) =>
        $.evolve({ appearance: { ...$.model.appearance, ...fields }, appearanceFeedback: Option.none() }),
      SaveSharedTheme: ({ settings }) =>
        $.evolve({ appearanceFeedback: Option.none() }).run(
          UpdateHubSettingsCommand.make(settings).pipe(
            Command.match({
              onSuccess: (settings) => Message.SharedThemeSaved({ settings }),
              onFailure: (error) => Message.SharedThemeFailed({ message: error.message }),
            }),
            Command.afterRefetch('5 seconds')
          )
        ),
      SharedThemeSaved: ({ settings }) =>
        $.evolve({
          appearance: {},
          appearanceFeedback: Option.some({ failed: false, message: 'Shared theme saved.' }),
        }).run(CacheSuiteTheme.make(settings).pipe(Command.asNoop)),
      SharedThemeFailed: ({ message }) => $.evolve({ appearanceFeedback: Option.some({ failed: true, message }) }),
      ChangedTimezone: ({ timezone }) => $.evolve({ timezone: Option.some(timezone), timezoneFeedback: Option.none() }),
      SaveTimezone: ({ settings }) =>
        $.evolve({ timezoneFeedback: Option.none() }).run(
          UpdateHubSettingsCommand.make(settings).pipe(
            Command.match({
              onSuccess: () => Message.TimezoneSaved(),
              onFailure: (error) => Message.TimezoneFailed({ message: error.message }),
            }),
            Command.afterRefetch('5 seconds')
          )
        ),
      TimezoneSaved: () =>
        $.evolve({
          timezone: Option.none(),
          timezoneFeedback: Option.some({ failed: false, message: 'Timezone saved.' }),
        }),
      TimezoneFailed: ({ message }) => $.evolve({ timezoneFeedback: Option.some({ failed: true, message }) }),
      SyncSources: () =>
        $.evolve({ syncFeedback: Option.none() }).run(
          TriggerSyncCommand.make({}).pipe(
            Command.match({
              onSuccess: (result) =>
                Message.FinishedSync({ feedback: { failed: false, message: syncSummary(result) } }),
              onFailure: (error) => Message.FinishedSync({ feedback: { failed: true, message: error.message } }),
            })
          )
        ),
      FinishedSync: ({ feedback }) => $.evolve({ syncFeedback: Option.some(feedback) }),
      ChangedSourceName: ({ id, name }) =>
        $.evolve({
          sourceNameDrafts: { ...$.model.sourceNameDrafts, [id]: name },
          sourceFeedback: Option.none(),
        }),
      RenameSource: ({ source, name }) => {
        const trimmed = Str.trim(name)
        if (!Str.isNonEmpty(trimmed)) {
          return $.evolve({ sourceFeedback: Option.some({ failed: true, message: 'Enter a display name.' }) })
        }
        if (trimmed === source.name) {
          return $.evolve({
            sourceFeedback: Option.none(),
            sourceNameDrafts: withoutSourceNameDraft($.model.sourceNameDrafts, source.id),
          })
        }
        return $.evolve({ sourceFeedback: Option.none() }).run(
          UpdateSourceCommand.make({
            id: source.id,
            isActive: source.isActive,
            ownerMemberId: source.ownerMemberId,
            name: trimmed,
          }).pipe(
            Command.match({
              onSuccess: () =>
                Message.FinishedSourceWrite({
                  feedback: { failed: false, message: 'Calendar source updated.' },
                  clearNameDraftId: source.id,
                }),
              onFailure: (error) =>
                Message.FinishedSourceWrite({
                  feedback: { failed: true, message: error.message },
                  clearNameDraftId: null,
                }),
            }),
            Command.afterRefetch('5 seconds')
          )
        )
      },
      UpdateSource: ({ source }) =>
        $.evolve({ sourceFeedback: Option.none() }).run(
          UpdateSourceCommand.make(source).pipe(
            Command.match({
              onSuccess: () =>
                Message.FinishedSourceWrite({
                  feedback: { failed: false, message: 'Calendar source updated.' },
                  clearNameDraftId: null,
                }),
              onFailure: (error) =>
                Message.FinishedSourceWrite({
                  feedback: { failed: true, message: error.message },
                  clearNameDraftId: null,
                }),
            }),
            Command.afterRefetch('5 seconds')
          )
        ),
      ConfirmDisconnect: ({ id }) => $.evolve({ disconnectId: Option.some(id), sourceFeedback: Option.none() }),
      CancelDisconnect: () => $.evolve({ disconnectId: Option.none() }),
      DisconnectSource: ({ id }) =>
        $.run(
          DisconnectSourceCommand.make({ id }).pipe(
            Command.match({
              onSuccess: () =>
                Message.FinishedSourceWrite({
                  feedback: { failed: false, message: 'Calendar disconnected.' },
                  clearNameDraftId: null,
                }),
              onFailure: (error) =>
                Message.FinishedSourceWrite({
                  feedback: { failed: true, message: error.message },
                  clearNameDraftId: null,
                }),
            }),
            Command.afterRefetch('5 seconds')
          )
        ),
      FinishedSourceWrite: ({ feedback, clearNameDraftId }) =>
        $.evolve({
          sourceFeedback: Option.some(feedback),
          disconnectId: Option.none(),
          sourceNameDrafts:
            clearNameDraftId === null
              ? $.model.sourceNameDrafts
              : withoutSourceNameDraft($.model.sourceNameDrafts, clearNameDraftId),
        }),
    }),
  head: () => [Head.title('Settings')],
  view: (h, model) => {
    const bootstrap = h.queries.bootstrap
    const metadata = Predicate.isTagged(bootstrap, 'Success') ? bootstrap.value : undefined
    const memberBusy = h.isRunning(SaveMemberCommand) || h.isRunning(DeleteMemberCommand)
    const displayBusy = h.isRunning(UpdateHubSettingsCommand)
    const syncing = h.isRunning(TriggerSyncCommand)
    const sourceBusy = h.isRunning(UpdateSourceCommand) || h.isRunning(DisconnectSourceCommand)
    const sourceToDisconnect = Option.getOrUndefined(model.disconnectId)
    const members = metadata?.members ?? []
    const editingMember = model.member.id !== undefined
    const confirmingId = Option.getOrUndefined(model.deleteId)
    const display = metadata === undefined ? undefined : { ...metadata.settings, ...model.display }
    const appearance = metadata === undefined ? undefined : { ...metadata.settings, ...model.appearance }
    const timezone = Option.getOrUndefined(model.timezone) ?? metadata?.settings.timezone ?? 'local'
    const { preference, effectiveTheme } = h.props
    const colorInput = (label: string, color: string, change: (value: string) => typeof AppearanceDraft.Type) =>
      h.label.class('grid gap-1.5').children(
        label,
        h.input
          .attr('type', 'color')
          .class('touch-target rounded-lg border border-rule-strong bg-paper p-1')
          .value(color)
          .disabled(displayBusy)
          .on('change', ({ value }) =>
            Message.ChangedSharedTheme({ fields: Schema.is(HexColor)(value) ? change(value) : {} })
          )
      )

    const feedback = (result: Option.Option<typeof Feedback.Type>) =>
      Option.match(result, {
        onNone: () => undefined,
        onSome: ({ message, failed }) =>
          h.p
            .attr('role', failed ? 'alert' : 'status')
            .class(failed ? 'text-sm text-danger' : 'text-sm text-success')
            .children(message),
      })
    const heading = (title: string) => h.h2.class('text-xl font-semibold tracking-tight').children(title)
    const toggle = (label: string, checked: boolean, change: (value: boolean) => typeof DisplayDraft.Type) =>
      h.label.class('touch-target flex w-fit cursor-pointer items-center gap-3 py-2').children(
        h.input
          .attr('type', 'checkbox')
          .class('size-5 accent-action')
          .checked(checked)
          .disabled(displayBusy)
          .on('change', ({ checked: enabled }) => Message.ChangedDisplay({ fields: change(enabled) })),
        label
      )

    const content = h.div.class('mx-auto flex max-w-3xl flex-col gap-5').children(
      h.h1.class('text-3xl font-bold tracking-tight').children('Garage Settings'),
      h.section
        .class(card)
        .attr('aria-labelledby', 'appearance-heading')
        .children(
          h.div.children(
            h.h2.id('appearance-heading').class('text-xl font-semibold tracking-tight').children('Appearance'),
            h.p
              .class('mt-1 text-sm text-secondary')
              .children('Your device preference applies across Garage when the shared theme is System.')
          ),
          h.div
            .attr('role', 'group')
            .attr('aria-label', 'Theme preference')
            .class(
              'inline-grid w-full grid-cols-3 gap-1 self-start rounded-xl border border-rule bg-surface p-1 sm:w-auto'
            )
            .children(
              Arr.map(ThemePreference.literals, (mode) =>
                h.button
                  .key(mode)
                  .attr('type', 'button')
                  .attr('aria-pressed', preference === mode ? 'true' : 'false')
                  .class(
                    'touch-target rounded-lg px-4 text-sm font-semibold',
                    preference === mode ? 'bg-action text-on-action' : 'text-secondary hover:bg-paper hover:text-ink'
                  )
                  .on('click', Message.AppearanceChanged({ preference: mode }))
                  .children(themeLabels[mode])
              )
            ),
          h.p
            .attr('role', 'status')
            .class('text-sm text-secondary')
            .children(
              preference === 'system'
                ? `Following system (${themeLabels[effectiveTheme]})`
                : `${themeLabels[effectiveTheme]} theme`
            ),
          appearance !== undefined &&
            h.form
              .class('flex flex-col gap-3 border-t border-rule pt-4 text-sm')
              .on('submit', Message.SaveSharedTheme({ settings: appearance }), { preventDefault: true })
              .children(
                h.label.class('grid gap-1.5').children(
                  'Shared Color Theme',
                  h.select
                    .class(field)
                    .disabled(displayBusy)
                    .on('change', ({ value }) =>
                      Message.ChangedSharedTheme({
                        fields: Schema.is(ThemePreset)(value) ? { themePreset: value } : {},
                      })
                    )
                    .children(
                      Arr.map(ThemePreset.literals, (preset) =>
                        h.option
                          .key(preset)
                          .attr('value', preset)
                          .selected(appearance.themePreset === preset)
                          .children(paletteLabels[preset])
                      )
                    )
                ),
                h.p.class('text-secondary').children('Applies to Hub, Planner, and the Wall Board.'),
                appearance.themePreset === 'custom' &&
                  h.div.class('flex flex-wrap gap-4').children(
                    colorInput(
                      'Custom Background',
                      appearance.customBgHex ?? customColorDefaults.background,
                      (customBgHex) => ({ customBgHex })
                    ),
                    colorInput(
                      'Custom Accent',
                      appearance.customAccentHex ?? customColorDefaults.accent,
                      (customAccentHex) => ({ customAccentHex })
                    )
                  ),
                h.button
                  .attr('type', 'submit')
                  .class(`${primary} self-start`)
                  .disabled(displayBusy)
                  .children('Save Shared Theme'),
                feedback(model.appearanceFeedback)
              )
        ),
      metadata === undefined &&
        h.p
          .attr('role', 'status')
          .class('text-sm text-secondary')
          .children(
            Predicate.isTagged(bootstrap, 'Failure')
              ? 'Could not load household settings. Try refreshing the page.'
              : 'Loading household settings…'
          ),
      h.section.class(card).children(
        heading('Garage Timezone'),
        metadata !== undefined &&
          h.form
            .class('flex flex-col gap-3 text-sm')
            .on('submit', Message.SaveTimezone({ settings: { ...metadata.settings, timezone } }), {
              preventDefault: true,
            })
            .children(
              h.label.class('grid gap-1.5').children(
                'Timezone',
                h.select
                  .class(field)
                  .disabled(displayBusy)
                  .on('change', ({ value }) => Message.ChangedTimezone({ timezone: value }))
                  .children(
                    !Arr.some(timezoneChoices, (choice) => choice.timezone === timezone) &&
                      h.option.attr('value', timezone).selected(true).children(timezone),
                    Arr.map(timezoneChoices, (choice) =>
                      h.option
                        .key(choice.timezone)
                        .attr('value', choice.timezone)
                        .selected(timezone === choice.timezone)
                        .children(choice.label)
                    )
                  )
              ),
              h.button
                .attr('type', 'submit')
                .class(`${primary} self-start`)
                .disabled(displayBusy)
                .children('Save Timezone'),
              feedback(model.timezoneFeedback)
            )
      ),
      h.section.class(card).children(
        heading('Household Members'),
        metadata !== undefined &&
          (Arr.isReadonlyArrayEmpty(metadata.members)
            ? h.p
                .class('text-sm text-secondary')
                .children('No household members yet. Add one to share their display name and color across Garage.')
            : h.ul.class('divide-y divide-rule border-y border-rule').children(
                Arr.map(metadata.members, (member) =>
                  h.li
                    .key(member.id)
                    .class('flex flex-wrap items-center justify-between gap-2 py-2 text-sm')
                    .children(
                      h.span
                        .class('flex min-w-0 items-center gap-2 break-words font-semibold')
                        .children(
                          h.span
                            .class('size-3 shrink-0 rounded-full')
                            .style({ backgroundColor: accentForToken(member.colorToken).dot }),
                          member.displayName
                        ),
                      confirmingId === member.id
                        ? h.div.class('flex flex-wrap items-center gap-2').children(
                            h.span.class('text-secondary').children('Remove from the household? Calendar events stay.'),
                            h.button
                              .attr('type', 'button')
                              .class(button)
                              .disabled(memberBusy)
                              .on('click', Message.CancelDelete())
                              .children('Cancel'),
                            h.button
                              .attr('type', 'button')
                              .class(button)
                              .disabled(memberBusy)
                              .on('click', Message.DeleteMember({ id: member.id }))
                              .children('Confirm Delete')
                          )
                        : h.div.class('flex gap-2').children(
                            h.button
                              .attr('type', 'button')
                              .attr('aria-label', `Edit ${member.displayName}`)
                              .class(button)
                              .disabled(memberBusy)
                              .on('click', Message.EditMember({ member }))
                              .children('Edit'),
                            h.button
                              .attr('type', 'button')
                              .attr('aria-label', `Delete ${member.displayName}`)
                              .class(button)
                              .disabled(memberBusy)
                              .on('click', Message.ConfirmDelete({ id: member.id }))
                              .children('Delete')
                          )
                    )
                )
              )),
        metadata !== undefined &&
          h.form
            .class('paper-inset flex flex-col gap-3 p-4 text-sm')
            .on('submit', Message.SaveMember(), { preventDefault: true })
            .children(
              h.h3.class('font-semibold').children(editingMember ? 'Edit Member' : 'Add Member'),
              h.label.class('grid gap-1.5').children(
                'Name',
                h.input
                  .attr('type', 'text')
                  .class(field)
                  .value(model.member.displayName)
                  .disabled(memberBusy)
                  .on('input', ({ value }) => Message.ChangedMemberName({ displayName: value }))
              ),
              h.fieldset.children(
                h.legend.class('mb-1.5').children('Color'),
                h.div.class('flex flex-wrap gap-2').children(
                  Arr.map(MemberColorToken.literals, (colorToken) => {
                    const accent = accentForToken(colorToken)
                    const selected = model.member.colorToken === colorToken
                    return h.button
                      .key(colorToken)
                      .attr('type', 'button')
                      .class(`${button} inline-flex items-center gap-2`)
                      .style({
                        backgroundColor: selected ? accent.background : undefined,
                        borderColor: selected ? accent.dot : undefined,
                        color: selected ? accent.foreground : undefined,
                      })
                      .attr('aria-pressed', selected ? 'true' : 'false')
                      .disabled(memberBusy)
                      .on('click', Message.ChangedMemberColor({ colorToken }))
                      .children(
                        h.span.class('size-3 rounded-full').style({ backgroundColor: accent.dot }),
                        memberColorLabels[colorToken]
                      )
                  })
                )
              ),
              h.div.class('flex flex-wrap gap-2').children(
                h.button
                  .attr('type', 'submit')
                  .class(primary)
                  .disabled(memberBusy || confirmingId !== undefined)
                  .children(editingMember ? 'Save Member' : 'Add Member'),
                editingMember &&
                  h.button
                    .attr('type', 'button')
                    .class(button)
                    .disabled(memberBusy)
                    .on('click', Message.ResetMemberForm())
                    .children('Cancel Edit')
              )
            ),
        feedback(model.memberFeedback)
      ),
      h.section.class(card).children(
        heading('Hub & Wall Board Settings'),
        display !== undefined &&
          h.form
            .class('flex flex-col gap-4 text-sm')
            .on('submit', Message.SaveDisplay({ settings: display }), { preventDefault: true })
            .children(
              h.div.class('grid gap-3 sm:grid-cols-2').children(
                h.label.class('grid gap-1.5').children(
                  'Hub display title',
                  h.input
                    .attr('type', 'text')
                    .class(field)
                    .value(display.hubTitle)
                    .disabled(displayBusy)
                    .on('input', ({ value }) => Message.ChangedDisplay({ fields: { hubTitle: value } }))
                ),
                h.label.class('grid gap-1.5').children(
                  'Clock format',
                  h.select
                    .class(field)
                    .disabled(displayBusy)
                    .on('change', ({ value }) =>
                      Message.ChangedDisplay({ fields: { clockFormat: value === '24h' ? '24h' : '12h' } })
                    )
                    .children(
                      h.option
                        .attr('value', '12h')
                        .selected(display.clockFormat === '12h')
                        .children('12-hour'),
                      h.option
                        .attr('value', '24h')
                        .selected(display.clockFormat === '24h')
                        .children('24-hour')
                    )
                )
              ),
              h.div.class('divide-y divide-rule border-y border-rule').children(
                toggle('Default Wall Board E-Ink mode', display.defaultEink, (defaultEink) => ({ defaultEink })),
                toggle('Show Pinned Note on Wall Board', display.showPinnedNote, (showPinnedNote) => ({
                  showPinnedNote,
                })),
                toggle('Show Daily Reminders on Wall Board', display.showRemindersOnBoard, (showRemindersOnBoard) => ({
                  showRemindersOnBoard,
                }))
              ),
              h.button
                .attr('type', 'submit')
                .class(`${primary} self-start`)
                .disabled(displayBusy)
                .children('Save Display Settings'),
              feedback(model.displayFeedback)
            )
      ),
      h.section.class(card).children(
        h.div.class('flex flex-wrap items-center justify-between gap-2').children(
          heading('Calendar Integrations'),
          h.button
            .attr('type', 'button')
            .class(button)
            .disabled(syncing)
            .on('click', Message.SyncSources())
            .children(syncing ? 'Syncing…' : 'Sync Now')
        ),
        h.props.googleConnected &&
          h.p.attr('role', 'status').class('text-sm text-success').children('Google Calendar connected.'),
        metadata?.googleOAuthConfigured === true
          ? h.a
              .attr('href', '/api/auth/google/start')
              // This is an HTTP endpoint, not a route for the SPA's catch-all router.
              .attr('target', '_top')
              .class(`${primary} inline-flex items-center self-start`)
              .children('Connect Google Calendar')
          : metadata === undefined
            ? undefined
            : h.p
                .class('text-sm text-secondary')
                .children(
                  'To connect Google Calendar, set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URL, and ENCRYPTION_KEY on the Hub server.'
                ),
        Match.valueTags(h.queries.sources, {
          Initial: () =>
            h.p.attr('role', 'status').class('text-sm text-secondary').children('Loading calendar sources…'),
          Failure: () =>
            h.p.attr('role', 'alert').class('text-sm text-danger').children('Could not load calendar sources.'),
          Success: ({ value }) =>
            Arr.isReadonlyArrayEmpty(value)
              ? h.p.class('text-sm text-secondary').children('No calendar sources are configured.')
              : h.ul.class('divide-y divide-rule border-y border-rule').children(
                  Arr.map(value, (source) =>
                    h.li
                      .key(source.id)
                      .class('grid gap-2 py-3 text-sm')
                      .children(
                        h.div
                          .class('flex flex-wrap items-center justify-between gap-2')
                          .children(
                            h.span
                              .class('min-w-0 truncate font-semibold')
                              .attr('title', source.name)
                              .children(source.name),
                            h.span
                              .class('rounded-full bg-surface px-3 py-1 text-xs font-medium')
                              .children(calendarSourceStatus(source))
                          ),
                        h.form
                          .class('flex min-w-0 flex-wrap items-end gap-2')
                          .on(
                            'submit',
                            Message.RenameSource({
                              source,
                              name: model.sourceNameDrafts[source.id] ?? source.name,
                            }),
                            { preventDefault: true }
                          )
                          .children(
                            h.label.class('grid min-w-0 flex-1 gap-1').children(
                              h.span.class('text-xs font-medium text-secondary').children('Display name'),
                              h.input
                                .attr('type', 'text')
                                .attr('aria-label', `Display name for ${source.name}`)
                                .attr('autocomplete', 'off')
                                .class(field)
                                .value(model.sourceNameDrafts[source.id] ?? source.name)
                                .disabled(sourceBusy)
                                .on('input', ({ value }) => Message.ChangedSourceName({ id: source.id, name: value }))
                            ),
                            h.button
                              .attr('type', 'submit')
                              .attr('aria-label', `Rename ${source.name}`)
                              .class(button)
                              .disabled(sourceBusy)
                              .children('Rename')
                          ),
                        h.div
                          .attr('role', 'group')
                          .attr('aria-label', `Event color for ${source.name}`)
                          .class('flex flex-wrap items-center gap-x-2 gap-y-1')
                          .children(
                            h.span.class('text-xs font-medium text-secondary').children('Event color'),
                            Arr.map(MemberColorToken.literals, (colorToken) => {
                              const label = memberColorLabels[colorToken]
                              const selected = source.colorToken === colorToken
                              return h.button
                                .key(colorToken)
                                .attr('type', 'button')
                                .attr('title', label)
                                .attr('aria-label', `Set ${source.name} event color to ${label}`)
                                .attr('aria-pressed', selected ? 'true' : 'false')
                                .class(
                                  'inline-flex size-8 items-center justify-center rounded-md border hover:bg-surface disabled:opacity-60',
                                  selected ? 'border-rule-strong bg-surface' : 'border-transparent'
                                )
                                .disabled(sourceBusy)
                                .on(
                                  'click',
                                  Message.UpdateSource({
                                    source: {
                                      id: source.id,
                                      isActive: source.isActive,
                                      ownerMemberId: source.ownerMemberId,
                                      colorToken,
                                    },
                                  })
                                )
                                .children(
                                  h.span.class('h-4 w-2 rounded-sm').style({
                                    backgroundColor: accentForToken(colorToken).dot,
                                  })
                                )
                            })
                          ),
                        source.provider === 'google' &&
                          h.div.class('flex flex-wrap items-end gap-3').children(
                            h.label.class('touch-target flex items-center gap-2').children(
                              h.input
                                .attr('type', 'checkbox')
                                .class('size-5 accent-action')
                                .attr('aria-label', `Sync ${source.name}`)
                                .checked(source.isActive)
                                .disabled(sourceBusy)
                                .on('change', ({ checked }) =>
                                  Message.UpdateSource({
                                    source: { id: source.id, isActive: checked, ownerMemberId: source.ownerMemberId },
                                  })
                                ),
                              'Sync calendar'
                            ),
                            h.label.class('grid min-w-36 flex-1 gap-1.5').children(
                              'Family member',
                              h.select
                                .class(field)
                                .attr('aria-label', `Family member for ${source.name}`)
                                .disabled(sourceBusy || metadata === undefined)
                                .on('change', ({ value }) =>
                                  Message.UpdateSource({
                                    source: {
                                      id: source.id,
                                      isActive: source.isActive,
                                      ownerMemberId: value === '' ? null : value,
                                    },
                                  })
                                )
                                .children(
                                  h.option
                                    .attr('value', '')
                                    .selected(!Arr.some(members, (member) => member.id === source.ownerMemberId))
                                    .children('Unassigned'),
                                  Arr.map(members, (member) =>
                                    h.option
                                      .key(member.id)
                                      .attr('value', member.id)
                                      .selected(source.ownerMemberId === member.id)
                                      .children(member.displayName)
                                  )
                                )
                            ),
                            sourceToDisconnect === source.id
                              ? h.div.class('flex flex-wrap items-center gap-2').children(
                                  h.span
                                    .class('text-secondary')
                                    .children('Remove from Hub? Events stay in Google Calendar.'),
                                  h.button
                                    .attr('type', 'button')
                                    .class(button)
                                    .disabled(sourceBusy)
                                    .on('click', Message.CancelDisconnect())
                                    .children('Keep'),
                                  h.button
                                    .attr('type', 'button')
                                    .class(button)
                                    .disabled(sourceBusy)
                                    .on('click', Message.DisconnectSource({ id: source.id }))
                                    .children('Confirm Disconnect')
                                )
                              : h.button
                                  .attr('type', 'button')
                                  .attr('aria-label', `Disconnect ${source.name}`)
                                  .class(button)
                                  .disabled(sourceBusy)
                                  .on('click', Message.ConfirmDisconnect({ id: source.id }))
                                  .children('Disconnect')
                          )
                      )
                  )
                ),
        }),
        feedback(model.syncFeedback),
        feedback(model.sourceFeedback)
      )
    )
    return renderAppShell({
      h,
      active: 'settings',
      hubTitle: Option.fromNullishOr(metadata?.settings.hubTitle),
      subtitle: 'Garage suite',
      preference: h.props.preference,
      changeTheme: (preference) => Message.AppearanceChanged({ preference }),
      content,
    })
  },
})
