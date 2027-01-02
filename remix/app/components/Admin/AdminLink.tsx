import { Button } from '@chakra-ui/react';
import { Link as RouterLink, useLocation } from 'react-router';

/** Settings → Admin. Every control lives on /admin, so this only opens it; older Lopu bookmarks keep their section. */
export const AdminLink = () => {
	const { hash } = useLocation();
	return (
		<Button as={RouterLink} to={hash.startsWith('#lopu-') ? `/admin/ai${hash}` : '/admin'} alignSelf="flex-start">
			Open Admin
		</Button>
	);
};
