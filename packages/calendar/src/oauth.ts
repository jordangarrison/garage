import * as Context from 'effect/Context'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Effect from 'effect/Effect'
import * as Base64Url from 'effect/encoding/Base64Url'
import * as HttpClient from 'effect/http/HttpClient'
import * as HttpClientRequest from 'effect/http/HttpClientRequest'
import * as HttpClientResponse from 'effect/http/HttpClientResponse'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Redacted from 'effect/Redacted'
import * as Schema from 'effect/Schema'

import { googleError } from './errors.js'

export class GoogleOAuthConfig extends Context.Service<
  GoogleOAuthConfig,
  {
    readonly clientId: string
    readonly clientSecret: Redacted.Redacted<string>
    readonly redirectUrl: string
  }
>()('@garage/calendar/oauth/GoogleOAuthConfig') {}

const AccessTokenResponse = Schema.Struct({ access_token: Schema.RedactedFromValue(Schema.NonEmptyString) })
const CodeResponse = Schema.Struct({
  ...AccessTokenResponse.fields,
  refresh_token: Schema.NonEmptyString.pipe(Schema.RedactedFromValue, Schema.optionalKey),
  expires_in: Schema.Natural,
})

export class GoogleOAuthClient extends Context.Service<GoogleOAuthClient>()(
  '@garage/calendar/oauth/GoogleOAuthClient',
  {
    make: Effect.gen(function* () {
      const config = yield* GoogleOAuthConfig
      const http = yield* HttpClient.HttpClient
      const random = yield* SecureRandom.SecureRandom

      const requestToken = (form: Readonly<Record<string, string | Redacted.Redacted<string>>>) =>
        http
          .execute(
            HttpClientRequest.post('https://oauth2.googleapis.com/token').pipe(HttpClientRequest.bodyUrlParams(form))
          )
          .pipe(Effect.flatMap(HttpClientResponse.filterStatusOk))

      const credentials = { client_id: config.clientId, client_secret: config.clientSecret }

      const buildAuthUrl = (state: string) => {
        const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
        url.search = new URLSearchParams({
          client_id: config.clientId,
          redirect_uri: config.redirectUrl,
          scope: 'https://www.googleapis.com/auth/calendar',
          access_type: 'offline',
          prompt: 'consent',
          response_type: 'code',
          state,
        }).toString()
        return url
      }

      const exchangeCode = Effect.fn('calendar.oauth.exchangeCode')(function* (code: string) {
        const response = yield* requestToken({
          ...credentials,
          code: Redacted.make(code),
          redirect_uri: config.redirectUrl,
          grant_type: 'authorization_code',
        }).pipe(
          Effect.flatMap(HttpClientResponse.schemaBodyJson(CodeResponse)),
          Effect.mapError(googleError('Could not exchange Google authorization code'))
        )
        return {
          accessToken: response.access_token,
          refreshToken: Option.fromUndefinedOr(response.refresh_token),
          expiresIn: response.expires_in,
        }
      })

      const refreshAccessToken = Effect.fn('calendar.oauth.refreshAccessToken')(function* (
        refreshToken: Redacted.Redacted<string>
      ) {
        const response = yield* requestToken({
          ...credentials,
          refresh_token: refreshToken,
          grant_type: 'refresh_token',
        }).pipe(
          Effect.flatMap(HttpClientResponse.schemaBodyJson(AccessTokenResponse)),
          Effect.mapError(googleError('Could not refresh Google access token'))
        )
        return { accessToken: response.access_token }
      })

      return {
        buildAuthUrl,
        exchangeCode,
        refreshAccessToken,
        generateState: random
          .randomBytes(32)
          .pipe(Effect.map(Base64Url.encode), Effect.withSpan('calendar.oauth.generateState')),
      }
    }),
  }
) {
  static readonly layer = Layer.effect(this, this.make)
}
