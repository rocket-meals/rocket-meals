import { AiConnectPermissionMap, AiConnectUserAccountability } from '../AiConnectDirectusAccount';

describe('AiConnectPermissionMap', () => {
  const map = AiConnectPermissionMap.fromRows(false, [
    { collection: 'profiles', action: 'read', fields: '*' },
    { collection: 'profiles', action: 'update', fields: 'canteen,price_group' },
    { collection: 'foods_feedbacks', action: 'create', fields: '["rating","comment"]' },
    { collection: 'foods_feedbacks', action: 'read', fields: null },
  ]);

  it('lists the allowed actions per collection', () => {
    expect(map.actions('profiles')).toEqual(['read', 'update']);
    expect(map.actions('foods_feedbacks')).toEqual(['create', 'read']);
    expect(map.actions('directus_roles')).toEqual([]);
  });

  it('checks fields per action', () => {
    expect(map.allowsField('profiles', 'read', 'nickname')).toBe(true);
    expect(map.allowsField('profiles', 'update', 'canteen')).toBe(true);
    expect(map.allowsField('profiles', 'update', 'nickname')).toBe(false);
    expect(map.allowsField('foods_feedbacks', 'create', 'comment')).toBe(true);
    expect(map.allowsField('foods_feedbacks', 'read', 'comment')).toBe(false);
  });

  it('allows everything for admins', () => {
    const admin = AiConnectPermissionMap.fromRows(true, []);
    expect(admin.actions('anything')).toEqual(['create', 'read', 'update', 'delete']);
    expect(admin.allowsField('anything', 'update', 'x')).toBe(true);
  });
});

describe('AiConnectUserAccountability.readGlobalAccess', () => {
  it('reads admin and app access like Directus and ignores ip restricted policies', () => {
    expect(AiConnectUserAccountability.readGlobalAccess([{ admin_access: false, app_access: false }])).toEqual({ admin: false, app: false });
    expect(AiConnectUserAccountability.readGlobalAccess([{ admin_access: 0, app_access: 1 }])).toEqual({ admin: false, app: true });
    expect(AiConnectUserAccountability.readGlobalAccess([{ admin_access: true, app_access: false }])).toEqual({ admin: true, app: true });
    expect(AiConnectUserAccountability.readGlobalAccess([{ admin_access: true, ip_access: ['10.0.0.0/8'] }])).toEqual({ admin: false, app: false });
  });
});
