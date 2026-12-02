import * as Config from 'effect/Config'

export const hubConfig = Config.all({
  host: Config.NonEmptyString('HOST').pipe(Config.withDefault('127.0.0.1')),
  port: Config.Port('PORT').pipe(Config.withDefault(3000)),
  databasePath: Config.NonEmptyString('DATABASE_PATH').pipe(Config.withDefault('./data/hub.sqlite')),
  demoMode: Config.Boolean('HUB_DEMO_MODE').pipe(Config.withDefault(false)),
  webDist: Config.NonEmptyString('HUB_WEB_DIST').pipe(Config.option),
  googleAccessToken: Config.Redacted('GOOGLE_ACCESS_TOKEN').pipe(Config.option),
})
