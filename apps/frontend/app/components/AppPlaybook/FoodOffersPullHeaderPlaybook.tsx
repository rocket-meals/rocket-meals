import React, { useState } from 'react';
import { FoodOffersPullHeaderView } from '@/components/FoodOffersPullHeader';

/** Playbook page of the area above the food offers list, with the pull hint that the web app does not show. */
const FoodOffersPullHeaderPlaybook = () => {
	const [startDate, setStartDate] = useState('2026-12-21');
	return <FoodOffersPullHeaderView startDate={startDate} onSelectStartDate={setStartDate} onOpenDatePicker={() => setStartDate('2026-12-21')} showPullHint />;
};

export default FoodOffersPullHeaderPlaybook;
