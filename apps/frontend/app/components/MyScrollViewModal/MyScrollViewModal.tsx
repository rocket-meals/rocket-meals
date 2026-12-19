import React, { ReactNode, createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, View, Text, useWindowDimensions } from 'react-native';
import { BottomSheetFlatList, BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { useTheme } from '@/hooks/useTheme';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ScrollViewModalContentProps } from 'repo-depkit-common-ui';

export interface MyScrollViewModalProps extends ScrollViewModalContentProps {
  // For FlatList mode
  renderItem?: (info: { item: any; index: number }) => ReactNode;
  keyExtractor?: (item: any, index: number) => string;
  onClose?: () => void;
  /**
   * Stays at the top while the content scrolls, e.g. a search field. On web it sits above the
   * scroll view (stickyHeaderIndices break the web scroll height there), on native it is the
   * first, sticky child of the scroll view.
   */
  stickyHeaderComponent?: ReactNode;
}

interface MyScrollViewModalScrollContextValue {
  /**
   * Scrolls so that the content position `y` (as `onLayout` of a direct child reports it) is
   * right below the sticky header.
   */
  scrollToContentY: (y: number, animated?: boolean) => void;
}

const MyScrollViewModalScrollContext = createContext<MyScrollViewModalScrollContextValue>({
  scrollToContentY: () => undefined,
});

/** Lets the content of a scroll-view modal scroll its modal, e.g. to the first upcoming date. */
export const useMyScrollViewModalScroll = () => useContext(MyScrollViewModalScrollContext);

const MyScrollViewModal: React.FC<MyScrollViewModalProps> = ({
  title,
  children,
  useFlatList = false,
  backgroundColor,
  data = [],
  renderItem,
  keyExtractor,
  ListHeaderComponent,
  ListFooterComponent,
  showsVerticalScrollIndicator = true,
  keyboardShouldPersistTaps = 'handled',
  onClose,
  disableHorizontalPadding = false,
  stickyHeaderComponent,
}) => {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();

  // On web browsers the safe-area bottom inset is 0 and the bottom-sheet scroll
  // area is clipped by browser chrome.  Add this ratio of the window height as an
  // extra bottom buffer so the user can always scroll to the very last item.
  const WEB_BOTTOM_PADDING_RATIO = 0.2;
  const extraBottomPadding = Platform.OS === 'web' ? windowHeight * WEB_BOTTOM_PADDING_RATIO : 0;

  const resolvedBackgroundColor = backgroundColor ?? theme.screen.background;

  // onClose must only fire when this component truly unmounts. The global modal
  // stack renders every stack item's MyScrollViewModal at the same tree position
  // (see ModalRenderer), so popping back to the previous modal re-renders the SAME
  // instance with the previous modal's props. With onClose in the effect deps, that
  // prop swap ran the cleanup with the just-popped modal's onClose (usually the
  // stack's close()) and closed the remaining modal too - e.g. the account-required
  // modal took the modal beneath it down with it despite showing the back chevron.
  const onCloseRef = React.useRef(onClose);
  React.useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  React.useEffect(() => () => { onCloseRef.current?.(); }, []);

  const scrollViewRef = useRef<any>(null);
  // The sticky header is the first child of the scroll view and covers the content below it
  const [stickyHeaderHeight, setStickyHeaderHeight] = useState(0);
  const scrollToContentY = useCallback((y: number, animated = false) => {
    const overlap = stickyHeaderComponent ? stickyHeaderHeight : 0;
    scrollViewRef.current?.scrollTo?.({ x: 0, y: Math.max(0, y - overlap), animated });
  }, [stickyHeaderComponent, stickyHeaderHeight]);
  const scrollContextValue = useMemo(() => ({ scrollToContentY }), [scrollToContentY]);

  const headerComponent = (
    <>
      {title && (
        <View
          style={{ backgroundColor: resolvedBackgroundColor, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 4 }}
        >
          <Text style={{ fontSize: 16, fontWeight: '600', color: theme.sheet.text }}>{title}</Text>
        </View>
      )}
      {ListHeaderComponent}
    </>
  );

  const footerComponent = ListFooterComponent || <View style={{ height: Math.max(24, insets.bottom + 16) + extraBottomPadding }} />;

  const contentStyle = { paddingBottom: 24 + insets.bottom + extraBottomPadding, paddingHorizontal: disableHorizontalPadding ? 0 : 20 };
  const scrollInsets = { bottom: insets.bottom };

  const containerStyle = { backgroundColor: resolvedBackgroundColor };

  if (useFlatList && renderItem && keyExtractor) {
    return (
      <BottomSheetFlatList
        data={data}
        keyExtractor={keyExtractor}
        renderItem={info => <>{renderItem(info)}</>}
        ListHeaderComponent={<>{headerComponent}</>}
        ListFooterComponent={<>{footerComponent}</>}
        style={containerStyle}
        contentContainerStyle={contentStyle}
        showsVerticalScrollIndicator={showsVerticalScrollIndicator}
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
        scrollIndicatorInsets={scrollInsets}
      />
    );
  }

  if (stickyHeaderComponent) {
    // Native: stickyHeaderIndices. Web: CSS sticky, because stickyHeaderIndices and a header
    // next to the scroll view both break the height of the web sheet (the sheet itself scrolled).
    const stickyHeader = (
      <View
        key="__sticky"
        style={[
          // Covers the side padding too, so the content does not show beside the header
          { backgroundColor: resolvedBackgroundColor, marginHorizontal: -contentStyle.paddingHorizontal, paddingHorizontal: contentStyle.paddingHorizontal, paddingTop: 4 },
          Platform.OS === 'web' ? styles.webSticky : null,
        ]}
        onLayout={event => setStickyHeaderHeight(event.nativeEvent.layout.height)}
      >
        {stickyHeaderComponent}
      </View>
    );
    return (
      <MyScrollViewModalScrollContext.Provider value={scrollContextValue}>
        <BottomSheetScrollView
          ref={scrollViewRef}
          style={containerStyle}
          contentContainerStyle={contentStyle}
          showsVerticalScrollIndicator={showsVerticalScrollIndicator}
          keyboardShouldPersistTaps={keyboardShouldPersistTaps}
          scrollIndicatorInsets={scrollInsets}
          stickyHeaderIndices={Platform.OS === 'web' ? undefined : [0]}
        >
          {stickyHeader}
          {headerComponent}
          {children}
          {footerComponent}
        </BottomSheetScrollView>
      </MyScrollViewModalScrollContext.Provider>
    );
  }

  return (
    <MyScrollViewModalScrollContext.Provider value={scrollContextValue}>
      <BottomSheetScrollView
        ref={scrollViewRef}
        style={containerStyle}
        contentContainerStyle={contentStyle}
        showsVerticalScrollIndicator={showsVerticalScrollIndicator}
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
        scrollIndicatorInsets={scrollInsets}
      >
        {headerComponent}
        {children}
        {footerComponent}
      </BottomSheetScrollView>
    </MyScrollViewModalScrollContext.Provider>
  );
};

const styles = StyleSheet.create({
  webSticky: {
    // react-native-web passes it on as CSS
    position: 'sticky' as any,
    top: 0,
    zIndex: 1,
  },
});

export default MyScrollViewModal;
