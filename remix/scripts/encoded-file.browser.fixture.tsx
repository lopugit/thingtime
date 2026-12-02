import { ThingtimeContext } from '../app/Providers/ThingtimeProvider';
import { Subject } from 'rxjs';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { ChakraProvider } from '@chakra-ui/react';
import { SharedMediaProvider } from '../app/components/Sharing/SharedMedia';
import { CharacterScope } from '../app/components/Characters/CharacterScope';
import { ThingAttachmentDetail } from '../app/components/Things/ThingAttachmentDetail';
import { PostAttachments } from '../app/components/Attachments/PostAttachments';
import { OpenFilePreviews } from '../app/components/Attachments/EncodedFilePreview';
import { FilePreviewSettings } from '../app/components/Settings/FilePreviewSettings';
import { ThingFilePreview } from '../app/components/Things/ThingFilePreview';

// Synthetic attachments; sizes come from the runner so transport stays exact.
const sizes = JSON.parse(new URLSearchParams(location.search).get('sizes') || '{}') as Record<string, number>;
const file = (id: string, name: string) => ({ id, name, size: sizes[id] ?? 0, contentType: 'application/octet-stream', mediaKind: 'file' as const });
const doc = file('doc', 'Document');
// A Files Thing bound to the same Document bytes (renders through tt-media).
const fileThing = { id: 'file-thing', thingtime: ['file'], crystal: { name: 'Synced Document', trashed: false, content: { attachmentId: 'synced', version: 'b'.repeat(64), size: sizes.synced ?? 0 } } };
const feed = [file('notes', 'notes.txt'), file('data', 'data.json.gz'), file('blob', 'blob.bin'), file('rtf', 'note.rtf')];

function Fixture() {
	return (
		<ThingtimeContext.Provider value={{ Everything: { thingtime: {}, events: new Subject() } } as any}>
			<CharacterScope.Provider value={{ id: 'fixture-owner' } as any}>
				<SharedMediaProvider>
					<main style={{ maxWidth: 860, margin: '20px auto', padding: 16 }}>
						<h1>Encoded file preview fixture</h1>
						<section aria-label="Attachment page">
							<ThingAttachmentDetail attachment={doc} references={[]} />
						</section>
						<section aria-label="Files Thing">
							<ThingFilePreview thing={fileThing} />
						</section>
						<section aria-label="Quick look">
							<OpenFilePreviews>
								<PostAttachments attachments={[file('quick', 'Quick.txt')]} />
							</OpenFilePreviews>
						</section>
						<section aria-label="Feed files">
							<PostAttachments attachments={feed} />
						</section>
						<section aria-label="Settings">
							<FilePreviewSettings />
						</section>
						<footer style={{ marginTop: 30 }}>End of fixture</footer>
					</main>
				</SharedMediaProvider>
			</CharacterScope.Provider>
		</ThingtimeContext.Provider>
	);
}

const router = createBrowserRouter([{ id: 'root', path: '*', element: <Fixture /> }], {
	hydrationData: { loaderData: { root: { user: { id: 'fixture-owner', accountKind: 'user' }, dataPlane: 'home' } } }
});
createRoot(document.getElementById('root')!).render(
	<ChakraProvider>
		<RouterProvider router={router} />
	</ChakraProvider>
);
