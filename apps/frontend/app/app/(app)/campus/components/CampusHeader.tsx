import React, { memo } from 'react';
import { View, Text } from 'react-native';
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { CustomTooltip, TooltipContent, TooltipText } from '@/components/CustomTooltip';
import IconButton from '@/components/UI/IconButton';
import { TranslationKeys } from '@/locales/keys';
import { ComponentIds } from '@/constants/ComponentIds';
import styles from '../styles';
import { isWeb } from '@/constants/Constants';

interface CampusHeaderProps {
    theme: any;
    translate: (key: string) => string;
    onToggleDrawer: () => void;
    onSort: () => void;
    onSuggestBuilding: () => void;
    drawerPosition: 'left' | 'right' | 'system' | undefined; // Added 'system'
}

const HeaderIconButton = ({
    triggerProps,
    onPress,
    nativeID,
    children,
}: {
    triggerProps: object;
    onPress: () => void;
    nativeID?: string;
    children: React.ReactNode;
}) => (
    <IconButton {...triggerProps} onPress={onPress} style={{ padding: 10 }} id={nativeID}>
        {children}
    </IconButton>
);

// Factories returning a stable `trigger` render-prop for CustomTooltip, so no
// new function-that-returns-JSX is defined inside the parent component body.
function makeMenuTrigger(onToggleDrawer: () => void, iconColor: string) {
    return (triggerProps: object) => (
        <HeaderIconButton triggerProps={triggerProps} onPress={onToggleDrawer} nativeID={ComponentIds.OPEN_DRAWER}>
            <Ionicons name="menu" size={24} color={iconColor} />
        </HeaderIconButton>
    );
}

function makeSortTrigger(onSort: () => void, iconColor: string) {
    return (triggerProps: object) => (
        <HeaderIconButton triggerProps={triggerProps} onPress={onSort}>
            <MaterialIcons name="sort" size={24} color={iconColor} />
        </HeaderIconButton>
    );
}

function makeSuggestBuildingTrigger(onSuggestBuilding: () => void, iconColor: string) {
    return (triggerProps: object) => (
        <HeaderIconButton triggerProps={triggerProps} onPress={onSuggestBuilding}>
            <MaterialIcons name="add-business" size={24} color={iconColor} />
        </HeaderIconButton>
    );
}

const CampusHeader: React.FC<CampusHeaderProps> = ({
    theme,
    translate,
    onToggleDrawer,
    onSort,
    onSuggestBuilding,
    drawerPosition,
}) => {
    // 'system' usually defaults to 'left' for LTR languages, but let's check how it's used.
    // In the original code: flexDirection: drawerPosition === 'right' ? 'row-reverse' : 'row'
    // So 'system' will fall back to 'row' (left) which is correct.

    return (
        <View style={{ ...styles.header, backgroundColor: theme.header.background, paddingHorizontal: isWeb ? 20 : 10 }}>
            <View style={[styles.row, { flexDirection: drawerPosition === 'right' ? 'row-reverse' : 'row' }]}>
                <View style={[styles.col1, { flexDirection: drawerPosition === 'right' ? 'row-reverse' : 'row' }]}>
                    <CustomTooltip
                        placement="top"
                        trigger={makeMenuTrigger(onToggleDrawer, theme.header.text)}
                    >
                        <TooltipContent bg={theme.tooltip.background} py="$1" px="$2">
                            <TooltipText fontSize="$sm" color={theme.tooltip.text}>
                                {`${translate(TranslationKeys.open_drawer)}`}
                            </TooltipText>
                        </TooltipContent>
                    </CustomTooltip>

                    <Text style={{ ...styles.heading, color: theme.header.text }}>{translate(TranslationKeys.campus)}</Text>
                </View>

                <View style={{ ...styles.col2, gap: isWeb ? 30 : 15 }}>
                    <CustomTooltip
                        placement="top"
                        trigger={makeSuggestBuildingTrigger(onSuggestBuilding, theme.header.text)}
                    >
                        <TooltipContent bg={theme.tooltip.background} py="$1" px="$2">
                            <TooltipText fontSize="$sm" color={theme.tooltip.text}>
                                {translate(TranslationKeys.building_suggestion_new_title)}
                            </TooltipText>
                        </TooltipContent>
                    </CustomTooltip>
                    <CustomTooltip
                        placement="top"
                        trigger={makeSortTrigger(onSort, theme.header.text)}
                    >
                        <TooltipContent bg={theme.tooltip.background} py="$1" px="$2">
                            <TooltipText fontSize="$sm" color={theme.tooltip.text}>
                                {`${translate(TranslationKeys.sort)}: ${translate(TranslationKeys.buildings)}`}
                            </TooltipText>
                        </TooltipContent>
                    </CustomTooltip>
                </View>
            </View>
        </View>
    );
};

export default memo(CampusHeader);
