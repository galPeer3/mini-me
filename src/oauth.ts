import type { Request, Response } from 'express';
import type { OAuthServerProvider, AuthorizationParams } from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type { OAuthClientInformationFull, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { InvalidClientMetadataError, InvalidGrantError, InvalidTargetError, InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type { Db } from './db.ts';
import { loginPage } from './html.ts';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;

/** The user id, null for a wrong login, or undefined when it already answered (too many tries). */
export type CheckLogin = (req: Request, res: Response, username: string, password: string) => Promise<number | null | undefined>;

/** Only Claude and programs on the user's own machine may receive a login. */
export function redirectAllowed(uri: string): boolean {
  if (uri === 'https://claude.ai/api/mcp/auth_callback' || uri === 'https://claude.com/api/mcp/auth_callback') return true;
  const u = new URL(uri);
  return u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname);
}

export class Provider implements OAuthServerProvider {
  constructor(private db: Db, private now: () => number, private mcpUrl: string) {}

  clientsStore = {
    getClient: (id: string): Promise<OAuthClientInformationFull | undefined> => this.db.getClient(id),
    registerClient: async (c: any): Promise<OAuthClientInformationFull> => {
      if (!c.redirect_uris.every(redirectAllowed)) throw new InvalidClientMetadataError('redirect_uri is not allowed on this server');
      await this.db.saveClient(c.client_id, c);
      return c;
    },
  };

  async authorize(client: OAuthClientInformationFull, p: AuthorizationParams, res: Response) {
    this.checkResource(p.resource);
    const pending = await this.db.issue('pending', 10 * MIN, this.now(), {
      clientId: client.client_id, data: { state: p.state, challenge: p.codeChallenge, redirectUri: p.redirectUri },
    });
    res.type('html').send(loginPage({ pending, host: new URL(p.redirectUri).host }));
  }

  /** The login form that authorize() showed posts here. */
  async login(req: Request, res: Response, check: CheckLogin) {
    const { pending = '', username = '', password = '' } = req.body ?? {};
    const row = await this.db.peek('pending', String(pending), this.now());
    if (!row) { res.status(400).type('html').send(loginPage({ fatal: 'הבקשה פגה. צריך להתחיל שוב את החיבור מ-Claude.' })); return; }
    const { state, challenge, redirectUri } = row.data;
    const userId = await check(req, res, String(username), String(password));
    if (userId === undefined) return;
    if (userId === null) {
      res.status(401).type('html').send(loginPage({ pending, host: new URL(redirectUri).host, error: 'שם המשתמש או הסיסמה שגויים' }));
      return;
    }
    if (!(await this.db.revoke(pending))) { res.status(400).end(); return; }
    const to = new URL(redirectUri);
    to.searchParams.set('code', await this.db.issue('code', 5 * MIN, this.now(), { userId, clientId: row.clientId!, data: { challenge, redirectUri } }));
    if (state) to.searchParams.set('state', state);
    res.redirect(303, to.href);
  }

  async challengeForAuthorizationCode(client: OAuthClientInformationFull, code: string) {
    return (await this.grant('code', client, code)).data.challenge;
  }
  async exchangeAuthorizationCode(client: OAuthClientInformationFull, code: string, _v?: string, redirectUri?: string, resource?: URL) {
    const row = await this.grant('code', client, code);
    if (redirectUri !== undefined && redirectUri !== row.data.redirectUri) throw new InvalidGrantError('redirect_uri does not match');
    this.checkResource(resource);
    if (!(await this.db.revoke(code))) throw new InvalidGrantError('Grant was already used');
    return this.tokens(row.userId!, client.client_id);
  }
  async exchangeRefreshToken(client: OAuthClientInformationFull, refresh: string, _s?: string[], resource?: URL) {
    const row = await this.grant('refresh', client, refresh);
    this.checkResource(resource);
    if (!(await this.db.revoke(refresh))) throw new InvalidGrantError('Grant was already used');
    return this.tokens(row.userId!, client.client_id);
  }
  async verifyAccessToken(token: string) {
    const row = await this.db.peek('access', token, this.now());
    if (!row) throw new InvalidTokenError('Token is invalid or expired');
    // Expiry was checked above. The SDK checks it again on the real clock, so convert in case ours is simulated.
    const expiresAt = Math.floor((Date.now() + row.expiresAt - this.now()) / 1000);
    return { token, clientId: row.clientId!, scopes: [], expiresAt, extra: { userId: row.userId } };
  }

  private async grant(kind: 'code' | 'refresh', client: OAuthClientInformationFull, token: string) {
    const row = await this.db.peek(kind, token, this.now());
    if (!row || row.clientId !== client.client_id) throw new InvalidGrantError('Grant is invalid or expired');
    return row;
  }
  private checkResource(r?: URL) {
    if (r && r.href.replace(/\/$/, '') !== this.mcpUrl) throw new InvalidTargetError('Unknown resource');
  }
  private async tokens(userId: number, clientId: string): Promise<OAuthTokens> {
    const now = this.now();
    return {
      access_token: await this.db.issue('access', HOUR, now, { userId, clientId }),
      refresh_token: await this.db.issue('refresh', 30 * DAY, now, { userId, clientId }),
      token_type: 'bearer', expires_in: HOUR / 1000,
    };
  }
}
