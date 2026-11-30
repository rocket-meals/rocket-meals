import React, { useCallback, useMemo } from 'react';
import { View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppSelector } from '@/redux/hooks';

import { useMyScrollViewModal } from '@/components/GlobalModal/useMyScrollViewModal';
import SettingsListSelectOption from '@/components/SettingsListSelectOption/SettingsListSelectOption';
import { CustomerConfig, getCustomerConfigurations, getCustomerEnumForConfig } from '@/config';
import { TranslationKeys } from '@/locales/keys';
import { useLanguage } from '@/hooks/useLanguage';

type CustomerConfigModalProps = {
        selectedServer: string;
        onSelect: (config: CustomerConfig) => void;
};

const useCustomerConfigModal = () => {
        const { show, close } = useMyScrollViewModal();
        const { translate } = useLanguage();
        const { primaryColor } = useAppSelector((state) => state.settings);

        const servers = useMemo(() => getCustomerConfigurations(), []);

        // Tenants on a shared server (Darmstadt on the test server) have the same server url, so an
        // option is identified by its customer key.
        const getOptionId = useCallback((config: CustomerConfig) => getCustomerEnumForConfig(config) ?? config.server_url, []);

        const getDisplayName = useCallback(
                (config: CustomerConfig) => config.projectName || getCustomerEnumForConfig(config) || '',
                []
        );

        const openCustomerConfigModal = useCallback(
                ({ selectedServer, onSelect }: CustomerConfigModalProps) => {
                        show({
                                title: translate(TranslationKeys.backend_server),
                                onClose: close,
                                children: (
                                        <View style={{ width: '100%' }}>
                                                <SettingsListSelectOption
                                                        options={servers.map((srv) => ({
                                                                id: getOptionId(srv),
                                                                label: getDisplayName(srv),
                                                                icon: <MaterialCommunityIcons name="server" size={24} />,
                                                        }))}
                                                        selectedOption={selectedServer}
                                                        onSelect={(option) => {
                                                                const selectedConfig = servers.find((srv) => getOptionId(srv) === option.id);
                                                                if (selectedConfig) {
                                                                        onSelect(selectedConfig);
                                                                }
                                                                close();
                                                        }}
                                                        iconBgColor={primaryColor}
                                                />
                                        </View>
                                ),
                        });
                },
                [close, getDisplayName, getOptionId, primaryColor, servers, show, translate]
        );

        return { openCustomerConfigModal, closeCustomerConfigModal: close };
};

export default useCustomerConfigModal;
