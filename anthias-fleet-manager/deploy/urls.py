from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import DeployTaskViewSet, MediaFileViewSet

router = DefaultRouter()
router.register('deploy', DeployTaskViewSet)
router.register('media', MediaFileViewSet)

urlpatterns = [
    path('', include(router.urls)),
]
