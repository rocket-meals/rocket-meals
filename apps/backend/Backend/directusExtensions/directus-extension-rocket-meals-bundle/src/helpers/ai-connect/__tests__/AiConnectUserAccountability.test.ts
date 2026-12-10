import { AiConnectUserAccountability } from '../AiConnectUserAccountability';

describe('AiConnectUserAccountability.readGlobalAccess', () => {
  it('reads admin and app access like Directus', () => {
    expect(AiConnectUserAccountability.readGlobalAccess([])).toEqual({ admin: false, app: false });
    expect(AiConnectUserAccountability.readGlobalAccess([{ admin_access: false, app_access: false }])).toEqual({ admin: false, app: false });
    expect(AiConnectUserAccountability.readGlobalAccess([{ admin_access: 0, app_access: 1 }])).toEqual({ admin: false, app: true });
    expect(AiConnectUserAccountability.readGlobalAccess([{ admin_access: true, app_access: false }])).toEqual({ admin: true, app: true });
  });

  it('ignores policies with an ip restriction', () => {
    expect(AiConnectUserAccountability.readGlobalAccess([{ admin_access: true, ip_access: ['10.0.0.0/8'] }])).toEqual({ admin: false, app: false });
    expect(AiConnectUserAccountability.readGlobalAccess([{ admin_access: true, ip_access: '10.0.0.0/8' }])).toEqual({ admin: false, app: false });
  });
});
