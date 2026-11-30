import React from 'react';
import { View } from 'react-native';
import { CollectibleAtType } from 'repo-depkit-common';

import CollectibleItem from './index';
import useActiveCollectibleEvent from '@/hooks/useActiveCollectibleEvent';

type CollectibleSpotProps = {
	collectibleKey: CollectibleAtType;
	isPreview?: boolean;
};

const CollectibleSpot: React.FC<CollectibleSpotProps> = ({ collectibleKey, isPreview }) => {
        const { activeCollectibleEvent } = useActiveCollectibleEvent();
        // Without a running event there is nothing to collect, so no empty space either
        if (!activeCollectibleEvent && !isPreview) {
                return null;
        }
        return (
                <View style={{ alignItems: 'center', marginVertical: 20 }}>
                        <CollectibleItem
                                collectibleKey={collectibleKey}
                                hideOnCollect={isPreview ? false : undefined}
                                isPreview={isPreview}
                                hideCounter
                        />
                </View>
        );
};

export default CollectibleSpot;
