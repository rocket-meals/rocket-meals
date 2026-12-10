import { CollectionNames, DatabaseTypes, RelationHelper } from 'repo-depkit-common';
import { MyDatabaseHelper } from '../MyDatabaseHelper';
import { AiConnectionCreate, AiConnectionRecord, AiConnectionRepository, AiConnectionTokenFields } from './AiConnectOAuthService';

/** Die Verbindungen von `ai-connect` in `ai_connections`, gelesen und geschrieben mit den Rechten des Servers. */
export class AiConnectionDirectusRepository implements AiConnectionRepository {
  constructor(private readonly myDatabaseHelper: MyDatabaseHelper) {}

  private get helper() {
    return this.myDatabaseHelper.getItemsServiceHelper<DatabaseTypes.AiConnections>(CollectionNames.AI_CONNECTIONS);
  }

  async create(data: AiConnectionCreate): Promise<string> {
    return String(await this.helper.createOne(data));
  }

  async findById(id: string): Promise<AiConnectionRecord | null> {
    const rows = await this.helper.readByQuery({
      filter: { id: { _eq: id } },
      fields: ['id', 'profile', 'user', 'access_token_hash', 'access_token_expires', 'refresh_token_hash', 'refresh_token_expires', 'date_last_used'],
      limit: 1,
    });
    const row = rows[0];
    const profile = RelationHelper.getId(row?.profile);
    const user = RelationHelper.getId(row?.user);
    if (!row || !profile || !user) {
      return null;
    }
    return {
      id: row.id,
      profile,
      user,
      access_token_hash: row.access_token_hash ?? null,
      access_token_expires: row.access_token_expires ?? null,
      refresh_token_hash: row.refresh_token_hash ?? null,
      refresh_token_expires: row.refresh_token_expires ?? null,
      date_last_used: row.date_last_used ?? null,
    };
  }

  async update(id: string, data: Partial<AiConnectionTokenFields & { date_last_used: string }>): Promise<void> {
    await this.helper.updateOne(id, data);
  }

  async delete(id: string): Promise<void> {
    await this.helper.deleteOne(id);
  }
}
