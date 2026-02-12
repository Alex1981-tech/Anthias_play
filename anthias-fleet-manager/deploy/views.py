import logging

from rest_framework import parsers, serializers, status, viewsets
from rest_framework.response import Response

from .models import DeployTask, MediaFile, detect_file_type
from .serializers import DeployTaskSerializer, MediaFileSerializer
from .tasks import _is_safe_url, execute_deploy, fetch_og_image_task, generate_image_thumbnail, transcode_video

logger = logging.getLogger(__name__)


class MediaFileViewSet(viewsets.ModelViewSet):
    """ViewSet for managing uploaded media files."""
    queryset = MediaFile.objects.all()
    serializer_class = MediaFileSerializer
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]

    def perform_create(self, serializer):
        uploaded_file = self.request.FILES.get('file')
        source_url = self.request.data.get('source_url')
        if uploaded_file:
            name = self.request.data.get('name') or uploaded_file.name
            file_type = detect_file_type(uploaded_file.name)
            instance = serializer.save(
                name=name,
                file_type=file_type,
                file_size=uploaded_file.size,
            )
            if file_type == 'video':
                instance.processing_status = 'processing'
                instance.save(update_fields=['processing_status'])
                transcode_video.delay(str(instance.id))
            elif file_type == 'image':
                generate_image_thumbnail.delay(str(instance.id))
        elif source_url:
            if not _is_safe_url(source_url):
                raise serializers.ValidationError({'source_url': 'URL points to a private or disallowed network.'})
            name = self.request.data.get('name') or source_url
            instance = serializer.save(
                name=name,
                source_url=source_url,
                file_type='web',
                file_size=0,
            )
            # Fetch og:image asynchronously to avoid blocking the request
            fetch_og_image_task.delay(str(instance.id), source_url)


class DeployTaskViewSet(viewsets.ModelViewSet):
    """ViewSet for managing deploy tasks."""
    queryset = DeployTask.objects.prefetch_related('target_players').all()
    serializer_class = DeployTaskSerializer

    def perform_create(self, serializer):
        """Save the deploy task and kick off the Celery task."""
        deploy_task = serializer.save()
        execute_deploy.delay(str(deploy_task.id))
