import * as Config from 'effect/Config'
import * as Schema from 'effect/Schema'

export const plannerConfig = Config.all({
  host: Config.NonEmptyString('HOST').pipe(Config.withDefault('127.0.0.1')),
  port: Config.Port('PORT').pipe(Config.withDefault(3001)),
  databasePath: Config.NonEmptyString('DATABASE_PATH').pipe(Config.withDefault('./data/planner.sqlite')),
  calendarUrl: Config.schema(Schema.URLFromString, 'CALENDAR_URL').pipe(Config.option),
  calendarDatabasePath: Config.NonEmptyString('CALENDAR_DATABASE_PATH').pipe(Config.option),
  demoMode: Config.Boolean('PLANNER_DEMO_MODE').pipe(Config.withDefault(true)),
  webDist: Config.NonEmptyString('PLANNER_WEB_DIST').pipe(Config.option),
})
