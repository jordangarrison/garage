import * as Config from 'effect/Config'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

const EncryptionKey = Schema.Uint8ArrayFromBase64.pipe(
  Schema.decodeTo(Schema.Uint8Array.check(Schema.makeFilter((key) => key.length === 32 || 'Expected a 32-byte key'))),
  Schema.Redacted
)

export const hubConfig = Config.all({
  host: Config.NonEmptyString('HOST').pipe(Config.withDefault('127.0.0.1')),
  port: Config.Port('PORT').pipe(Config.withDefault(3000)),
  databasePath: Config.NonEmptyString('DATABASE_PATH').pipe(Config.withDefault('./data/hub.sqlite')),
  demoMode: Config.Boolean('HUB_DEMO_MODE').pipe(Config.withDefault(false)),
  webDist: Config.NonEmptyString('HUB_WEB_DIST').pipe(Config.option),
  mcpToken: Config.schema(Schema.NonEmptyString.pipe(Schema.Redacted), 'HUB_MCP_TOKEN').pipe(Config.option),
  googleAccessToken: Config.Redacted('GOOGLE_ACCESS_TOKEN').pipe(Config.option),
  googleClientId: Config.NonEmptyString('GOOGLE_CLIENT_ID').pipe(Config.option),
  googleClientSecret: Config.schema(Schema.NonEmptyString.pipe(Schema.Redacted), 'GOOGLE_CLIENT_SECRET').pipe(
    Config.option
  ),
  googleRedirectUrl: Config.schema(Schema.URLFromString, 'GOOGLE_REDIRECT_URL').pipe(
    Config.withDefault(new URL('http://localhost:3000/api/auth/google/callback'))
  ),
  encryptionKey: Config.schema(EncryptionKey, 'ENCRYPTION_KEY').pipe(Config.option),
}).pipe(
  Config.map((config) => ({
    ...config,
    googleOAuth: Option.all({
      clientId: config.googleClientId,
      clientSecret: config.googleClientSecret,
      encryptionKey: config.encryptionKey,
    }),
  }))
)
